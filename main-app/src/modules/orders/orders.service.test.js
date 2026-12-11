// Unit tests for the order-expiry logic added for the payment feature:
// checkout now schedules an expiry job, and expireOrder cancels unpaid orders.

import { vi, describe, it, expect, beforeEach } from "vitest";


vi.mock("../../shared/config/db.js", () => ({ default: {
  $transaction: vi.fn((cb) => cb({})),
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
  findOne: vi.fn(),
  update: vi.fn(),
  findMany: vi.fn(),
} }));

vi.mock("../../shared/queue/orderExpiryQueue.js", () => ({
  scheduleOrderExpiry: vi.fn(),
  cancelOrderExpiry: vi.fn(),
}));

vi.mock("../../shared/queue/emailQueue.js", () => ({
  sendOrderExpiredEmail: vi.fn(),
}));

import prisma from "../../shared/config/db.js";
import cartRepository from "../cart/cart.repository.js";
import productsRepository from "../products/products.repository.js";
import ordersRepository from "./orders.repository.js";
import {
  scheduleOrderExpiry,
  cancelOrderExpiry,
} from "../../shared/queue/orderExpiryQueue.js";
import { sendOrderExpiredEmail } from "../../shared/queue/emailQueue.js";
import * as service from "./orders.service.js";

beforeEach(() => vi.clearAllMocks());

describe("expireOrder", () => {
  it("restores stock, cancels a still-pending order and emails the customer", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      userId: 3,
      status: "pending",
      total: 150000,
      items: [{ productId: 1, quantity: 2 }],
    });
    productsRepository.update.mockResolvedValue({ id: 1 });
    ordersRepository.update.mockResolvedValue({ id: 7 });
    prisma.user.findUnique.mockResolvedValue({
      name: "Ada",
      email: "ada@example.com",
    });

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(true);
    expect(productsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { stock: { increment: 2 } },
      }),
      expect.anything(),
    );
    expect(ordersRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "cancelled" } }),
      expect.anything(),
    );
    expect(sendOrderExpiredEmail).toHaveBeenCalledTimes(1);
  });

  it("leaves a paid order alone and restores no stock", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      userId: 3,
      status: "paid",
      total: 150000,
      items: [{ productId: 1, quantity: 2 }],
    });

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(false);
    expect(productsRepository.update).not.toHaveBeenCalled();
    expect(ordersRepository.update).not.toHaveBeenCalled();
    expect(sendOrderExpiredEmail).not.toHaveBeenCalled();
  });

  it("returns false when the order no longer exists", async () => {
    ordersRepository.findOne.mockResolvedValue(null);

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(false);
  });

  it("skips a pending order whose payment is held in processing (amount mismatch)", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      userId: 3,
      status: "pending",
      total: 150000,
      items: [{ productId: 1, quantity: 2 }],
      payment: { status: "processing" },
    });

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(false);
    expect(productsRepository.update).not.toHaveBeenCalled(); // stock not released
    expect(ordersRepository.update).not.toHaveBeenCalled(); // order not cancelled
    expect(sendOrderExpiredEmail).not.toHaveBeenCalled();
  });

  it("skips a pending order whose payment already succeeded", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      userId: 3,
      status: "pending",
      total: 150000,
      items: [{ productId: 1, quantity: 2 }],
      payment: { status: "success" },
    });

    const cancelled = await service.expireOrder(7);

    expect(cancelled).toBe(false);
    expect(ordersRepository.update).not.toHaveBeenCalled();
  });
});
