// Integration tests: real Express app + routes + controller + service +
// middleware, and the real Paystack client (so HMAC signature verification is
// genuinely exercised). Only the network (fetch), the database repositories and
// the Redis-backed queues are mocked.

import { vi, describe, it, expect, beforeEach } from "vitest";

// Imports run before normal code, so the env vars are set inside vi.hoisted
vi.hoisted(() => {
  process.env.JWT_SECRET = "test-secret";
  process.env.PAYSTACK_SECRET_KEY = "sk_test_123";
  process.env.PAYSTACK_CALLBACK_URL = "https://shop.test/paid";
});


import crypto from "crypto";
import request from "supertest";
import jwt from "jsonwebtoken";





vi.mock("../../shared/config/db.js", () => ({ default: {
  $transaction: vi.fn((cb) => cb({})),
  user: { findUnique: vi.fn() },
} }));

vi.mock("../../shared/queue/emailQueue.js", () => ({
  sendWelcomeEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendOrderConfirmationEmail: vi.fn(),
  sendPaymentConfirmationEmail: vi.fn(),
  sendPaymentRefundedEmail: vi.fn(),
  sendOrderExpiredEmail: vi.fn(),
  sendPaymentMismatchAlert: vi.fn(),
}));

vi.mock("../../shared/queue/orderExpiryQueue.js", () => ({
  scheduleOrderExpiry: vi.fn(),
  cancelOrderExpiry: vi.fn(),
}));

vi.mock("./payments.repository.js", () => ({ default: {
  findOne: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
} }));

vi.mock("../orders/orders.repository.js", () => ({ default: {
  findOne: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
} }));

import paymentsRepository from "./payments.repository.js";
import ordersRepository from "../orders/orders.repository.js";
import { cancelOrderExpiry } from "../../shared/queue/orderExpiryQueue.js";
import {
  sendPaymentConfirmationEmail,
} from "../../shared/queue/emailQueue.js";
import app from "../../app.js";

const token = jwt.sign({ id: 3 }, process.env.JWT_SECRET);
const auth = `Bearer ${token}`;

// Route fetch calls to the right Paystack-shaped response
function mockPaystack({ verify } = {}) {
  global.fetch = vi.fn(async (url) => {
    const ok = (data) => ({ ok: true, status: 200, json: async () => ({ status: true, data }) });

    if (url.includes("/transaction/initialize")) {
      return ok({ authorization_url: "https://paystack.test/pay/xyz", access_code: "xyz" });
    }
    if (url.includes("/transaction/verify")) {
      return ok(verify ?? { status: "success", amount: 150000, id: 99, paid_at: "2026-11-27T10:30:00Z" });
    }
    if (url.includes("/refund")) {
      return ok({ status: "success" });
    }
    return ok({});
  });
}

const sign = (raw) =>
  crypto
    .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
    .update(raw)
    .digest("hex");

beforeEach(() => vi.clearAllMocks());

describe("POST /api/v1/payments/orders/:orderId/initialize", () => {
  it("requires authentication", async () => {
    const res = await request(app).post("/api/v1/payments/orders/7/initialize");

    expect(res.status).toBe(401);
  });

  it("rejects a non-numeric order id", async () => {
    const res = await request(app)
      .post("/api/v1/payments/orders/abc/initialize")
      .set("Authorization", auth);

    expect(res.status).toBe(400);
  });

  it("initializes payment and returns the authorization URL", async () => {
    mockPaystack();
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      status: "pending",
      total: 150000,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      user: { email: "ada@example.com" },
      payment: null,
    });
    paymentsRepository.create.mockResolvedValue({ id: 10 });
    paymentsRepository.update.mockResolvedValue({
      id: 10,
      orderId: 7,
      reference: "order_7_abc",
      amount: 150000,
      status: "pending",
      authorizationUrl: "https://paystack.test/pay/xyz",
    });

    const res = await request(app)
      .post("/api/v1/payments/orders/7/initialize")
      .set("Authorization", auth);

    expect(res.status).toBe(201);
    expect(res.body.data.authorizationUrl).toBe("https://paystack.test/pay/xyz");
  });
});

describe("POST /api/v1/payments/webhook", () => {
  const payload = JSON.stringify({
    event: "charge.success",
    data: { reference: "order_7_abc" },
  });

  const paymentWithOrder = {
    id: 10,
    orderId: 7,
    reference: "order_7_abc",
    amount: 150000,
    status: "pending",
    order: {
      id: 7,
      userId: 3,
      status: "pending",
      total: 150000,
      items: [{ quantity: 1, price: 150000, product: { name: "Shoe" } }],
      user: { name: "Ada", email: "ada@example.com" },
    },
  };

  it("rejects a missing/invalid signature with 401", async () => {
    mockPaystack();

    const res = await request(app)
      .post("/api/v1/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-paystack-signature", "not-the-right-signature")
      .send(payload);

    expect(res.status).toBe(401);
    expect(paymentsRepository.findOne).not.toHaveBeenCalled();
  });

  it("finalises a valid charge.success: marks paid, cancels expiry, emails", async () => {
    mockPaystack();
    paymentsRepository.findOne.mockResolvedValue(paymentWithOrder);
    paymentsRepository.update.mockResolvedValue({ id: 10 });
    ordersRepository.updateMany.mockResolvedValue({ count: 1 });

    const res = await request(app)
      .post("/api/v1/payments/webhook")
      .set("Content-Type", "application/json")
      .set("x-paystack-signature", sign(payload))
      .send(payload);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ received: true });
    expect(ordersRepository.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 7, status: "pending" },
        data: { status: "paid" },
      }),
      expect.anything(),
    );
    expect(cancelOrderExpiry).toHaveBeenCalledWith(7);
    expect(sendPaymentConfirmationEmail).toHaveBeenCalledTimes(1);
  });
});
