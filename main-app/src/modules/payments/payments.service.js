const crypto = require("crypto");
const prisma = require("../../shared/config/db");
const paymentsRepository = require("./payments.repository");
const ordersRepository = require("../orders/orders.repository");
const selects = require("./payments.selects");
const AppError = require("../../shared/utils/AppError");
const paystack = require("../../shared/integrations/paystack");
const {
  ORDER_STATUS,
  PAYMENT_STATUS,
} = require("../../shared/constants/statuses");
const { cancelOrderExpiry } = require("../../shared/queue/orderExpiryQueue");
const {
  sendPaymentConfirmationEmail,
  sendPaymentRefundedEmail,
  sendPaymentMismatchAlert,
} = require("../../shared/queue/emailQueue");

// A per-order reference Paystack can echo back to us on the webhook. Kept stable
// across retries so a customer can reopen the same checkout page and still pay.
function newReference(orderId) {
  return `order_${orderId}_${crypto.randomBytes(8).toString("hex")}`;
}

// Shape a payment row into the response initialize returns (selects.initialized).
function paymentView(payment, orderId) {
  return {
    id: payment.id,
    orderId,
    reference: payment.reference,
    amount: payment.amount,
    status: payment.status,
    authorizationUrl: payment.authorizationUrl,
    accessCode: payment.accessCode,
  };
}

// True when a payment already has a live, unpaid checkout session we can reuse.
function hasLiveSession(payment) {
  return Boolean(
    payment &&
      payment.status === PAYMENT_STATUS.PENDING &&
      payment.authorizationUrl,
  );
}

/**
 * Start (or resume) payment for a pending order. Returns the Paystack
 * authorization URL the customer is redirected to.
 */
async function initializePayment(userId, orderId) {
  const order = await ordersRepository.findOne({
    where: { id: orderId, userId },
    select: {
      id: true,
      status: true,
      total: true,
      expiresAt: true,
      user: { select: { email: true } },
      payment: {
        select: {
          id: true,
          reference: true,
          status: true,
          amount: true,
          authorizationUrl: true,
          accessCode: true,
        },
      },
    },
  });

  if (!order) throw new AppError("Order not found", 404);

  if (order.payment?.status === PAYMENT_STATUS.SUCCESS) {
    throw new AppError("This order has already been paid for", 400);
  }

  if (order.status !== ORDER_STATUS.PENDING) {
    throw new AppError("This order is not awaiting payment", 400);
  }

  if (order.expiresAt && order.expiresAt.getTime() <= Date.now()) {
    throw new AppError("This order has expired", 400);
  }

  // Customer coming back to pay: if we already initialized a session, return the
  // saved URL. Re-sending a reference Paystack has already seen is rejected, so
  // calling initialize again would hand them an error instead of a payment page.
  if (hasLiveSession(order.payment)) {
    return paymentView(order.payment, orderId);
  }

  // No live session yet. One payment row per order (orderId is unique); the
  // reference is stable, so a row whose initialize never completed is retried
  // with the same reference (Paystack has not seen it).
  let reference = order.payment?.reference ?? newReference(orderId);

  if (!order.payment) {
    try {
      await paymentsRepository.create({
        data: {
          orderId,
          reference,
          amount: order.total,
          status: PAYMENT_STATUS.PENDING,
        },
        select: { id: true },
      });
    } catch (err) {
      // Double-click race: a concurrent request created the row first and the
      // unique orderId rejected ours. Adopt the row that won so both requests
      // converge on one payment and the customer gets a single payment link.
      if (err.code !== "P2002") throw err;

      const existing = await paymentsRepository.findOne({
        where: { orderId },
        select: {
          id: true,
          reference: true,
          status: true,
          amount: true,
          authorizationUrl: true,
          accessCode: true,
        },
      });

      // Winner already finished initializing — hand back its session as-is.
      if (hasLiveSession(existing)) return paymentView(existing, orderId);

      // Winner is still mid-initialize: continue with its reference, not ours,
      // so the update below targets the row that actually exists.
      if (existing) reference = existing.reference;
    }
  }

  const transaction = await paystack.initializeTransaction({
    email: order.user.email,
    amount: order.total, // kobo
    reference,
    callbackUrl: process.env.PAYSTACK_CALLBACK_URL,
    metadata: { orderId, userId },
  });

  return paymentsRepository.update({
    where: { reference },
    data: {
      authorizationUrl: transaction.authorization_url,
      accessCode: transaction.access_code,
      status: PAYMENT_STATUS.PENDING,
      failureReason: null,
    },
    select: selects.initialized,
  });
}

/**
 * Entry point for Paystack webhooks. Verifies the signature, then finalises
 * successful charges. Always safe to call again for the same event.
 */
async function handleWebhook(rawBody, signature) {
  if (!paystack.isValidSignature(rawBody, signature)) {
    throw new AppError("Invalid webhook signature", 401);
  }

  let event;

  try {
    event = JSON.parse(Buffer.from(rawBody).toString("utf8"));
  } catch {
    throw new AppError("Invalid webhook payload", 400);
  }

  if (event?.event === "charge.success") {
    await finalizeSuccessfulCharge(event.data?.reference);
  }

  // Any other event type is acknowledged with 200 and ignored.
  return { received: true };
}

async function finalizeSuccessfulCharge(reference) {
  if (!reference) return;

  const payment = await paymentsRepository.findOne({
    where: { reference },
    select: selects.withOrder,
  });

  if (!payment) return; // not a reference we issued

  // Nothing left for automation to do. SUCCESS/REFUNDED are finalised; PROCESSING
  // means a previous charge was held for an amount mismatch and is awaiting manual
  // resolution. Returning here keeps repeat webhooks and verify calls from
  // re-verifying and re-alerting ops about the same held payment.
  if (
    payment.status === PAYMENT_STATUS.SUCCESS ||
    payment.status === PAYMENT_STATUS.REFUNDED ||
    payment.status === PAYMENT_STATUS.PROCESSING
  ) {
    return;
  }

  // Trust Paystack's own verify endpoint, not the webhook body, for the amount
  // and final status.
  const verified = await paystack.verifyTransaction(reference);

  if (verified.status !== "success") return; // not actually paid

  if (verified.amount !== payment.amount) {
    // Hold it for a human: don't fulfil and don't auto-refund. The payment stays
    // in `processing` and an ops alert goes out so someone can decide.
    await paymentsRepository.update({
      where: { id: payment.id },
      data: {
        status: PAYMENT_STATUS.PROCESSING,
        failureReason: `amount mismatch: expected ${payment.amount}, got ${verified.amount}`,
      },
      select: { id: true },
    });

    console.error(
      `[payments] amount mismatch on order ${payment.orderId}: expected ${payment.amount}, got ${verified.amount}`,
    );

    const adminEmail = process.env.ADMIN_ALERT_EMAIL;

    if (adminEmail) {
      sendPaymentMismatchAlert(adminEmail, {
        orderId: payment.orderId,
        reference: payment.reference,
        expected: payment.amount,
        paid: verified.amount,
        customerEmail: payment.order?.user?.email ?? null,
      });
    } else {
      console.error(
        "[payments] ADMIN_ALERT_EMAIL not set; amount mismatch not alerted by email",
      );
    }

    return;
  }

  // The order expired and was cancelled before the customer paid: refund them.
  if (payment.order.status === ORDER_STATUS.CANCELLED) {
    await refundLateCharge(payment, verified);
    return;
  }

  await markPaid(payment, verified);
}

async function markPaid(payment, verified) {
  // Claim the order atomically: the paid transition only runs while it is still
  // pending. This is the single gate that makes finalisation safe against both
  // concurrent duplicate webhooks and the expiry job racing us — the database,
  // not an earlier in-memory read, decides who wins.
  let claimedCount = 0;

  await prisma.$transaction(async (tx) => {
    const claimed = await ordersRepository.updateMany(
      {
        where: { id: payment.orderId, status: ORDER_STATUS.PENDING },
        data: { status: ORDER_STATUS.PAID },
      },
      tx,
    );

    claimedCount = claimed.count;

    // Someone else already moved the order on; don't touch the payment here.
    if (claimedCount === 0) return;

    await paymentsRepository.update(
      {
        where: { id: payment.id },
        data: {
          status: PAYMENT_STATUS.SUCCESS,
          paystackId: verified.id ? String(verified.id) : null,
          paidAt: verified.paid_at ? new Date(verified.paid_at) : new Date(),
          failureReason: null,
        },
        select: { id: true },
      },
      tx,
    );
  });

  if (claimedCount === 0) {
    // The order is no longer pending. Re-read to find out why.
    const order = await ordersRepository.findOne({
      where: { id: payment.orderId },
      select: { status: true },
    });

    // Expiry cancelled it after we checked: the customer paid for a cancelled
    // order, so refund them. (Already paid => a duplicate webhook won; stop.)
    if (order?.status === ORDER_STATUS.CANCELLED) {
      await refundLateCharge(payment, verified);
    }

    return;
  }

  // We are the one call that moved the order to paid. Only we notify, so the
  // customer gets exactly one confirmation email.
  await cancelOrderExpiry(payment.orderId);

  if (payment.order.user) {
    sendPaymentConfirmationEmail(
      payment.order.user,
      payment.order,
      payment.reference,
    );
  }
}

async function refundLateCharge(payment, verified) {
  let status = PAYMENT_STATUS.REFUNDED;
  let failureReason = "order expired before payment; auto-refunded";

  try {
    await paystack.refundTransaction(payment.reference);
  } catch (err) {
    status = PAYMENT_STATUS.REFUND_FAILED;
    failureReason = `refund failed: ${err.message}`;
    console.error(
      `[payments] refund failed for order ${payment.orderId}:`,
      err.message,
    );
  }

  await paymentsRepository.update({
    where: { id: payment.id },
    data: {
      status,
      paystackId: verified.id ? String(verified.id) : null,
      paidAt: verified.paid_at ? new Date(verified.paid_at) : new Date(),
      failureReason,
    },
    select: { id: true },
  });

  if (status === PAYMENT_STATUS.REFUNDED && payment.order.user) {
    sendPaymentRefundedEmail(
      payment.order.user,
      payment.order,
      payment.amount,
      payment.reference,
    );
  }
}

async function getPaymentForOrder(userId, orderId) {
  const order = await ordersRepository.findOne({
    where: { id: orderId, userId },
    select: { id: true, payment: { select: selects.status } },
  });

  if (!order) throw new AppError("Order not found", 404);
  if (!order.payment) {
    throw new AppError("No payment has been started for this order", 404);
  }

  return order.payment;
}

/**
 * Owner-triggered verification — used by the Paystack callback/redirect page, or
 * for local testing without a public webhook URL. Runs the exact same
 * finalisation as the webhook (verify with Paystack, mark paid, or refund a late
 * payment), so the two paths can never diverge. Idempotent: calling it after the
 * webhook already finalised just returns the current status.
 */
async function verifyPayment(userId, orderId) {
  const order = await ordersRepository.findOne({
    where: { id: orderId, userId },
    select: { id: true, payment: { select: { reference: true } } },
  });

  if (!order) throw new AppError("Order not found", 404);
  if (!order.payment) {
    throw new AppError("No payment has been started for this order", 404);
  }

  await finalizeSuccessfulCharge(order.payment.reference);

  return getPaymentForOrder(userId, orderId);
}

module.exports = {
  initializePayment,
  handleWebhook,
  getPaymentForOrder,
  verifyPayment,
};
