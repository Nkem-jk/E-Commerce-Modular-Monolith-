/// Unit tests for the customer side of orders: checkout, viewing orders and cancelling.
// The database, stock, email and expiry timer are faked, so no real service is called.

import { vi, describe, it, expect, beforeEach } from "vitest";


vi.mock("../../shared/config/db.js", () => ({ default: {
  $transaction: vi.fn(),
  user: { findUnique: vi.fn() },
} }));

vi.mock("../cart/cart.repository.js", () => ({ default: {
  findMany: vi.fn(),
  deleteMany: vi.fn(),
} }));

vi.mock("../products/products.repository.js", () => ({ default: {
  update: vi.fn(),
} }));

vi.mock("./orders.repository.js", () => ({ default: {
  create: vi.fn(),
  findMany: vi.fn(),
  findOne: vi.fn(),
  update: vi.fn(),
} }));

// The email is faked, so no email job is added to Redis
vi.mock("../../shared/queue/emailQueue.js", () => ({
  sendOrderExpiredEmail: vi.fn(),
}));

// The expiry timer is faked, so no job is added to Redis
vi.mock("../../shared/queue/orderExpiryQueue.js", () => ({
  scheduleOrderExpiry: vi.fn(),
  cancelOrderExpiry: vi.fn(),
}));

import prisma from "../../shared/config/db.js";
import cartRepository from "../cart/cart.repository.js";
import productsRepository from "../products/products.repository.js";
import ordersRepository from "./orders.repository.js";
import {
  scheduleOrderExpiry,
  cancelOrderExpiry,
} from "../../shared/queue/orderExpiryQueue.js";
import * as ordersService from "./orders.service.js";

beforeEach(() => {
  vi.clearAllMocks();

  prisma.$transaction.mockImplementation((callback) => callback({}));
});

describe("checkout", () => {
  beforeEach(() => {
    prisma.user.findUnique.mockResolvedValue({
      name: "Ada",
      email: "ada@example.com",
    });
  });

  it("creates an order from the cart, takes the stock and empties the cart", async () => {
    cartRepository.findMany.mockResolvedValue([
      {
        productId: 1,
        quantity: 2,
        product: { id: 1, name: "Solar Panel", price: 150000, stock: 5 },
      },
    ]);
    ordersRepository.create.mockResolvedValue({ id: 10, total: 300000, items: [] });

    await ordersService.checkout(7);

    // The total is 2 x 150000 kobo (1,500 naira each)
    expect(ordersRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: 7, total: 300000 }),
      }),
      expect.anything(),
    );

    expect(productsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1 },
        data: { stock: { decrement: 2 } },
      }),
      expect.anything(),
    );

    expect(cartRepository.deleteMany).toHaveBeenCalledWith(
      { where: { userId: 7 } },
      expect.anything(),
    );
  });

  it("saves each item with the price it had at the time of purchase", async () => {
    cartRepository.findMany.mockResolvedValue([
      {
        productId: 1,
        quantity: 2,
        product: { id: 1, name: "Solar Panel", price: 150000, stock: 5 },
      },
    ]);
    ordersRepository.create.mockResolvedValue({ id: 10, total: 300000, items: [] });

    await ordersService.checkout(7);

    const { data } = ordersRepository.create.mock.calls[0][0];
    expect(data.items.create).toEqual([
      { productId: 1, quantity: 2, price: 150000 },
    ]);
  });

  it("sets an expiry time and schedules the automatic cancel", async () => {
    cartRepository.findMany.mockResolvedValue([
      {
        productId: 1,
        quantity: 1,
        product: { id: 1, name: "Solar Panel", price: 150000, stock: 5 },
      },
    ]);
    ordersRepository.create.mockResolvedValue({ id: 10, total: 150000, items: [] });

    await ordersService.checkout(7);

    // The order is saved with an expiry time in the future
    const { data } = ordersRepository.create.mock.calls[0][0];
    expect(data.expiresAt.getTime()).toBeGreaterThan(Date.now());
    // The automatic cancel is scheduled for this order, so unpaid stock is released
    expect(scheduleOrderExpiry).toHaveBeenCalledWith(10, expect.any(Number));
  });

  it("refuses to check out when the cart is empty", async () => {
    cartRepository.findMany.mockResolvedValue([]);

    const error = await ordersService.checkout(7).catch((err) => err);

    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Your cart is empty");
    expect(ordersRepository.create).not.toHaveBeenCalled();
  });

  it("refuses when an item quantity is more than the stock", async () => {
    cartRepository.findMany.mockResolvedValue([
      {
        productId: 1,
        quantity: 5,
        product: { id: 1, name: "Solar Panel", price: 150000, stock: 2 },
      },
    ]);

    const error = await ordersService.checkout(7).catch((err) => err);

    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Only 2 left of Solar Panel");
    expect(ordersRepository.create).not.toHaveBeenCalled();
  });
});

describe("getMyOrders", () => {
  it("returns the user's orders, newest first", async () => {
    ordersRepository.findMany.mockResolvedValue([{ id: 10 }, { id: 9 }]);

    const orders = await ordersService.getMyOrders(7);

    expect(orders).toEqual([{ id: 10 }, { id: 9 }]);
    // Only this user's orders are read, newest first
    expect(ordersRepository.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 7 },
        orderBy: { createdAt: "desc" },
      }),
    );
  });
});

describe("getMyOrder", () => {
  it("returns the order when it belongs to the user", async () => {
    ordersRepository.findOne.mockResolvedValue({ id: 10 });

    const order = await ordersService.getMyOrder(7, 10);

    expect(order).toEqual({ id: 10 });
    // The order is only looked up if it belongs to this user
    expect(ordersRepository.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 10, userId: 7 } }),
    );
  });

  it("throws 404 when the order is not found", async () => {
    ordersRepository.findOne.mockResolvedValue(null);

    const error = await ordersService.getMyOrder(7, 999).catch((err) => err);

    expect(error.statusCode).toBe(404);
    expect(error.message).toBe("Order not found");
  });
});

describe("cancelOrder", () => {
  it("cancels a pending order and puts the stock back", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 10,
      status: "pending",
      items: [{ productId: 1, quantity: 2 }],
    });
    ordersRepository.update.mockResolvedValue({ id: 10, status: "cancelled" });

    await ordersService.cancelOrder(7, 10);

    expect(productsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 1 },
        data: { stock: { increment: 2 } },
      }),
      expect.anything(),
    );
    // The order is marked as cancelled
    expect(ordersRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 10 },
        data: { status: "cancelled" },
      }),
      expect.anything(),
    );
  });

  it("removes the scheduled automatic cancel after cancelling", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 10,
      status: "pending",
      items: [{ productId: 1, quantity: 2 }],
    });
    ordersRepository.update.mockResolvedValue({ id: 10, status: "cancelled" });

    await ordersService.cancelOrder(7, 10);

    // The timer is no longer needed, so it is removed
    expect(cancelOrderExpiry).toHaveBeenCalledWith(10);
  });

  it("refuses to cancel an order that is already paid", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 10,
      status: "paid",
      items: [],
    });

    const error = await ordersService.cancelOrder(7, 10).catch((err) => err);

    expect(error.statusCode).toBe(400);
    expect(error.message).toBe("Only pending orders can be cancelled");
    expect(productsRepository.update).not.toHaveBeenCalled();
  });

  it("throws 404 when the order is not found", async () => {
    ordersRepository.findOne.mockResolvedValue(null);

    const error = await ordersService.cancelOrder(7, 999).catch((err) => err);

    expect(error.statusCode).toBe(404);
  });
});