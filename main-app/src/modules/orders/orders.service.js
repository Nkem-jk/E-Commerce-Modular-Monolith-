const prisma = require("../../shared/config/db");
const cartRepository = require("../cart/cart.repository");
const productsRepository = require("../products/products.repository");
const ordersRepository = require("./orders.repository");
const selects = require("./orders.selects");
const AppError = require("../../shared/utils/AppError");
const { ORDER_STATUS, PAYMENT_STATUS } = require("../../shared/constants/statuses");
const {
  scheduleOrderExpiry,
  cancelOrderExpiry,
} = require("../../shared/queue/orderExpiryQueue");
const { sendOrderExpiredEmail } = require("../../shared/queue/emailQueue");

// How long stock is held for a pending order before it is auto-cancelled.
const ORDER_HOLD_MS =
  (Number(process.env.ORDER_HOLD_MINUTES) || 15) * 60 * 1000;

async function restoreStock(items, tx) {
  for (const item of items) {
    await productsRepository.update(
      {
        where: { id: item.productId },
        data: { stock: { increment: item.quantity } },
        select: { id: true },
      },
      tx,
    );
  }
}

async function checkout(userId) {
  const order = await prisma.$transaction(async (tx) => {
    const cartItems = await cartRepository.findMany(
      {
        where: { userId },
        select: {
          productId: true,
          quantity: true,
          product: {
            select: { id: true, name: true, price: true, stock: true },
          },
        },
      },
      tx,
    );

    if (cartItems.length === 0) throw new AppError("Your cart is empty", 400);

    for (const item of cartItems) {
      if (item.quantity > item.product.stock) {
        throw new AppError(
          `Only ${item.product.stock} left of ${item.product.name}`,
          400,
        );
      }
    }

    const total = cartItems.reduce(
      (sum, item) => sum + item.product.price * item.quantity,
      0,
    );

    const order = await ordersRepository.create(
      {
        data: {
          userId,
          total,
          // Stock is held until this moment; after it, the order is auto-cancelled
          expiresAt: new Date(Date.now() + ORDER_HOLD_MS),
          items: {
            create: cartItems.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              price: item.product.price,
            })),
          },
        },
        select: selects.order,
      },
      tx,
    );

    for (const item of cartItems) {
      await productsRepository.update(
        {
          where: { id: item.productId },
          data: { stock: { decrement: item.quantity } },
          select: { id: true },
        },
        tx,
      );
    }

    await cartRepository.deleteMany({ where: { userId } }, tx);

    return order;
  });

  // Delayed job cancels the order and restores stock if it isn't paid in time.
  // Never throws; the periodic sweep in the expiry worker is the safety net.
  await scheduleOrderExpiry(order.id, ORDER_HOLD_MS);

  // The confirmation email no longer goes out here: it is sent after payment.
  return order;
}

async function getMyOrders(userId) {
  return ordersRepository.findMany({
    where: { userId },
    select: selects.order,
    orderBy: { createdAt: "desc" },
  });
}

async function getMyOrder(userId, orderId) {
  const order = await ordersRepository.findOne({
    where: { id: orderId, userId },
    select: selects.order,
  });

  if (!order) throw new AppError("Order not found", 404);

  return order;
}

async function cancelOrder(userId, orderId) {
  const cancelled = await prisma.$transaction(async (tx) => {
    const order = await ordersRepository.findOne(
      {
        where: { id: orderId, userId },
        select: selects.cancelInfo,
      },
      tx,
    );

    if (!order) throw new AppError("Order not found", 404);

    if (order.status !== ORDER_STATUS.PENDING) {
      throw new AppError("Only pending orders can be cancelled", 400);
    }

    await restoreStock(order.items, tx);

    return ordersRepository.update(
      {
        where: { id: orderId },
        data: { status: ORDER_STATUS.CANCELLED },
        select: selects.order,
      },
      tx,
    );
  });

  // The order is gone; the delayed expiry job would be a no-op, so drop it.
  await cancelOrderExpiry(orderId);

  return cancelled;
}

/**
 * System-initiated cancellation when the 15-minute hold lapses. No userId: this
 * runs from the expiry worker, not a request. Only touches orders that are still
 * pending, so a paid order is never reversed, and it is safe to run more than
 * once (the delayed job and the periodic sweep can both fire for one order).
 * Returns true only when this call is the one that cancelled the order.
 */
async function expireOrder(orderId) {
  const result = await prisma.$transaction(async (tx) => {
    const order = await ordersRepository.findOne(
      {
        where: { id: orderId },
        select: selects.expiryInfo,
      },
      tx,
    );

    if (!order || order.status !== ORDER_STATUS.PENDING) {
      return { cancelled: false, order };
    }

    // Money may already be with us: a successful charge, or one held for review
    // (an amount mismatch sits in `processing`). Never cancel or release stock
    // for those — leave them for payment to finalise or for ops to resolve.
    if (
      order.payment &&
      (order.payment.status === PAYMENT_STATUS.PROCESSING ||
        order.payment.status === PAYMENT_STATUS.SUCCESS)
    ) {
      return { cancelled: false, order };
    }

    await restoreStock(order.items, tx);

    await ordersRepository.update(
      {
        where: { id: orderId },
        data: { status: ORDER_STATUS.CANCELLED },
        select: { id: true },
      },
      tx,
    );

    return { cancelled: true, order };
  });

  if (result.cancelled) {
    const user = await prisma.user.findUnique({
      where: { id: result.order.userId },
      select: { name: true, email: true },
    });

    if (user) sendOrderExpiredEmail(user, result.order);
  }

  return result.cancelled;
}

module.exports = {
  checkout,
  getMyOrders,
  getMyOrder,
  cancelOrder,
  expireOrder,
};