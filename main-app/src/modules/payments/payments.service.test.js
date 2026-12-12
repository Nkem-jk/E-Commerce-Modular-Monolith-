// Unit tests for the payment service. Every boundary (database, Paystack, the
// queues) is mocked, so these exercise the business logic only.

import { vi, describe, it, expect, beforeEach } from "vitest";


vi.mock("../../shared/config/db.js", () => ({ default: {
  // Run the transaction callback immediately with a throwaway tx handle
  $transaction: vi.fn((cb) => cb({})),
} }));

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

vi.mock("../../shared/integrations/paystack.js", () => ({
  initializeTransaction: vi.fn(),
  verifyTransaction: vi.fn(),
  refundTransaction: vi.fn(),
  isValidSignature: vi.fn(),
}));

vi.mock("../../shared/queue/orderExpiryQueue.js", () => ({
  cancelOrderExpiry: vi.fn(),
}));

vi.mock("../../shared/queue/emailQueue.js", () => ({
  sendPaymentConfirmationEmail: vi.fn(),
  sendPaymentRefundedEmail: vi.fn(),
  sendPaymentMismatchAlert: vi.fn(),
}));

import paymentsRepository from "./payments.repository.js";
import ordersRepository from "../orders/orders.repository.js";
import * as paystack from "../../shared/integrations/paystack.js";
import { cancelOrderExpiry } from "../../shared/queue/orderExpiryQueue.js";
import {
  sendPaymentConfirmationEmail,
  sendPaymentRefundedEmail,
  sendPaymentMismatchAlert,
} from "../../shared/queue/emailQueue.js";
import * as service from "./payments.service.js";

const futureDate = () => new Date(Date.now() + 10 * 60 * 1000);
const pastDate = () => new Date(Date.now() - 1000);

// A payment row joined to its order, as payments.selects.withOrder returns it
const withOrder = (overrides = {}) => ({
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
  ...overrides,
});

beforeEach(() => vi.clearAllMocks());

describe("initializePayment", () => {
  it("throws 404 when the order does not exist", async () => {
    ordersRepository.findOne.mockResolvedValue(null);

    await expect(service.initializePayment(3, 7)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("throws 400 when the order is already paid", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      status: "paid",
      total: 150000,
      expiresAt: futureDate(),
      user: { email: "ada@example.com" },
      payment: { id: 10, reference: "order_7_abc", status: "success" },
    });

    await expect(service.initializePayment(3, 7)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(paystack.initializeTransaction).not.toHaveBeenCalled();
  });

  it("throws 400 when the order is not pending", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      status: "cancelled",
      total: 150000,
      expiresAt: futureDate(),
      user: { email: "ada@example.com" },
      payment: null,
    });

    await expect(service.initializePayment(3, 7)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("throws 400 when the hold has already lapsed", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      status: "pending",
      total: 150000,
      expiresAt: pastDate(),
      user: { email: "ada@example.com" },
      payment: null,
    });

    await expect(service.initializePayment(3, 7)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("creates a payment and returns the Paystack authorization URL", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      status: "pending",
      total: 150000,
      expiresAt: futureDate(),
      user: { email: "ada@example.com" },
      payment: null,
    });
    paymentsRepository.create.mockResolvedValue({ id: 10 });
    paystack.initializeTransaction.mockResolvedValue({
      authorization_url: "https://paystack.test/pay/xyz",
      access_code: "xyz",
    });
    paymentsRepository.update.mockResolvedValue({
      id: 10,
      orderId: 7,
      reference: "order_7_abc",
      amount: 150000,
      status: "pending",
      authorizationUrl: "https://paystack.test/pay/xyz",
    });

    const result = await service.initializePayment(3, 7);

    expect(paymentsRepository.create).toHaveBeenCalledTimes(1);
    expect(paystack.initializeTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ada@example.com", amount: 150000 }),
    );
    expect(result.authorizationUrl).toBe("https://paystack.test/pay/xyz");
  });

  it("returns the saved authorization URL without re-calling Paystack when a session already exists", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      status: "pending",
      total: 150000,
      expiresAt: futureDate(),
      user: { email: "ada@example.com" },
      payment: {
        id: 10,
        reference: "order_7_existing",
        status: "pending",
        amount: 150000,
        authorizationUrl: "https://paystack.test/pay/saved",
        accessCode: "saved",
      },
    });

    const result = await service.initializePayment(3, 7);

    // Re-sending a used reference would error, so we must not call Paystack again
    expect(paystack.initializeTransaction).not.toHaveBeenCalled();
    expect(paymentsRepository.create).not.toHaveBeenCalled();
    expect(paymentsRepository.update).not.toHaveBeenCalled();
    expect(result.authorizationUrl).toBe("https://paystack.test/pay/saved");
    expect(result.reference).toBe("order_7_existing");
  });

  it("re-initializes with the same reference when there is no saved session yet", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      status: "pending",
      total: 150000,
      expiresAt: futureDate(),
      user: { email: "ada@example.com" },
      // Row exists (a prior initialize never completed) but no URL was saved
      payment: {
        id: 10,
        reference: "order_7_existing",
        status: "pending",
        amount: 150000,
        authorizationUrl: null,
        accessCode: null,
      },
    });
    paystack.initializeTransaction.mockResolvedValue({
      authorization_url: "https://paystack.test/pay/again",
      access_code: "again",
    });
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    await service.initializePayment(3, 7);

    expect(paymentsRepository.create).not.toHaveBeenCalled();
    expect(paystack.initializeTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ reference: "order_7_existing" }),
    );
  });

  // Double-click race: two requests both see no payment and both try to create.
  const racingOrder = () => ({
    id: 7,
    status: "pending",
    total: 150000,
    expiresAt: futureDate(),
    user: { email: "ada@example.com" },
    payment: null, // our request sees none
  });

  it("on a create conflict, returns the winning request's live session", async () => {
    ordersRepository.findOne.mockResolvedValue(racingOrder());
    paymentsRepository.create.mockRejectedValue({ code: "P2002" });
    // The row the winner created, already initialized
    paymentsRepository.findOne.mockResolvedValue({
      id: 10,
      reference: "order_7_win",
      status: "pending",
      amount: 150000,
      authorizationUrl: "https://paystack.test/pay/win",
      accessCode: "win",
    });

    const result = await service.initializePayment(3, 7);

    expect(paystack.initializeTransaction).not.toHaveBeenCalled();
    expect(paymentsRepository.update).not.toHaveBeenCalled();
    expect(result.authorizationUrl).toBe("https://paystack.test/pay/win");
    expect(result.reference).toBe("order_7_win");
  });

  it("on a create conflict with no session yet, adopts the winner's reference", async () => {
    ordersRepository.findOne.mockResolvedValue(racingOrder());
    paymentsRepository.create.mockRejectedValue({ code: "P2002" });
    paymentsRepository.findOne.mockResolvedValue({
      id: 10,
      reference: "order_7_win",
      status: "pending",
      amount: 150000,
      authorizationUrl: null, // winner still mid-initialize
      accessCode: null,
    });
    paystack.initializeTransaction.mockResolvedValue({
      authorization_url: "https://paystack.test/pay/xyz",
      access_code: "xyz",
    });
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    await service.initializePayment(3, 7);

    // Uses the winner's reference, not the one this request generated
    expect(paystack.initializeTransaction).toHaveBeenCalledWith(
      expect.objectContaining({ reference: "order_7_win" }),
    );
    expect(paymentsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { reference: "order_7_win" } }),
    );
  });

  it("rethrows a non-P2002 create error", async () => {
    ordersRepository.findOne.mockResolvedValue(racingOrder());
    paymentsRepository.create.mockRejectedValue(new Error("db down"));

    await expect(service.initializePayment(3, 7)).rejects.toThrow("db down");
    expect(paystack.initializeTransaction).not.toHaveBeenCalled();
  });
});

describe("handleWebhook", () => {
  const body = (reference = "order_7_abc") =>
    JSON.stringify({ event: "charge.success", data: { reference } });

  it("throws 401 when the signature is invalid", async () => {
    paystack.isValidSignature.mockReturnValue(false);

    await expect(service.handleWebhook(body(), "bad-sig")).rejects.toMatchObject(
      { statusCode: 401 },
    );
    expect(paymentsRepository.findOne).not.toHaveBeenCalled();
  });

  it("ignores event types other than charge.success", async () => {
    paystack.isValidSignature.mockReturnValue(true);

    const result = await service.handleWebhook(
      JSON.stringify({ event: "charge.failed", data: {} }),
      "sig",
    );

    expect(result).toEqual({ received: true });
    expect(paymentsRepository.findOne).not.toHaveBeenCalled();
  });

  it("marks the order paid, cancels expiry and sends the confirmation email", async () => {
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(withOrder());
    paystack.verifyTransaction.mockResolvedValue({
      status: "success",
      amount: 150000,
      id: 99,
      paid_at: "2026-11-27T10:30:00Z",
    });
    ordersRepository.updateMany.mockResolvedValue({ count: 1 }); // we claimed it
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    await service.handleWebhook(body(), "sig");

    // The order transition is guarded on status: pending so only one winner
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

  it("does not re-send the email when a concurrent webhook already claimed the order", async () => {
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(withOrder());
    paystack.verifyTransaction.mockResolvedValue({
      status: "success",
      amount: 150000,
      id: 99,
    });
    // Our claim loses the race: 0 rows changed, and the order is already paid
    ordersRepository.updateMany.mockResolvedValue({ count: 0 });
    ordersRepository.findOne.mockResolvedValue({ status: "paid" });

    await service.handleWebhook(body(), "sig");

    expect(cancelOrderExpiry).not.toHaveBeenCalled();
    expect(sendPaymentConfirmationEmail).not.toHaveBeenCalled();
    expect(paystack.refundTransaction).not.toHaveBeenCalled();
  });

  it("refunds when the order was cancelled by expiry after the pre-check (claim loses)", async () => {
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(withOrder()); // pending at read
    paystack.verifyTransaction.mockResolvedValue({
      status: "success",
      amount: 150000,
      id: 99,
    });
    // Expiry cancelled it between the pre-check and our claim
    ordersRepository.updateMany.mockResolvedValue({ count: 0 });
    ordersRepository.findOne.mockResolvedValue({ status: "cancelled" });
    paystack.refundTransaction.mockResolvedValue({ status: "success" });
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    await service.handleWebhook(body(), "sig");

    expect(paystack.refundTransaction).toHaveBeenCalledWith("order_7_abc");
    expect(sendPaymentConfirmationEmail).not.toHaveBeenCalled();
    expect(sendPaymentRefundedEmail).toHaveBeenCalledTimes(1);
  });

  it("is idempotent: does nothing when the payment is already successful", async () => {
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(
      withOrder({ status: "success" }),
    );

    await service.handleWebhook(body(), "sig");

    expect(paystack.verifyTransaction).not.toHaveBeenCalled();
    expect(ordersRepository.update).not.toHaveBeenCalled();
  });

  it("does not re-verify or re-alert a payment already held in processing", async () => {
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(
      withOrder({ status: "processing" }), // held earlier for an amount mismatch
    );

    await service.handleWebhook(body(), "sig");

    expect(paystack.verifyTransaction).not.toHaveBeenCalled();
    expect(sendPaymentMismatchAlert).not.toHaveBeenCalled();
    expect(paymentsRepository.update).not.toHaveBeenCalled();
  });

  it("ignores a reference that is not one of ours", async () => {
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(null);

    const result = await service.handleWebhook(body("unknown"), "sig");

    expect(result).toEqual({ received: true });
    expect(paystack.verifyTransaction).not.toHaveBeenCalled();
  });

  it("holds the payment and alerts an admin when the verified amount does not match", async () => {
    process.env.ADMIN_ALERT_EMAIL = "ops@example.com";
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(withOrder());
    paystack.verifyTransaction.mockResolvedValue({
      status: "success",
      amount: 500, // tampered amount
      id: 99,
    });
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    await service.handleWebhook(body(), "sig");

    // Not fulfilled and not auto-refunded — held in `processing`
    expect(ordersRepository.updateMany).not.toHaveBeenCalled();
    expect(paystack.refundTransaction).not.toHaveBeenCalled();
    expect(sendPaymentConfirmationEmail).not.toHaveBeenCalled();
    expect(paymentsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "processing" }),
      }),
    );
    // Ops is alerted with the amounts for a manual decision
    expect(sendPaymentMismatchAlert).toHaveBeenCalledWith(
      "ops@example.com",
      expect.objectContaining({ orderId: 7, expected: 150000, paid: 500 }),
    );
  });

  it("does not throw when a mismatch occurs and no admin email is configured", async () => {
    delete process.env.ADMIN_ALERT_EMAIL;
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(withOrder());
    paystack.verifyTransaction.mockResolvedValue({
      status: "success",
      amount: 500,
      id: 99,
    });
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    await service.handleWebhook(body(), "sig");

    expect(sendPaymentMismatchAlert).not.toHaveBeenCalled();
  });

  it("refunds and emails the customer when the order already expired", async () => {
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(
      withOrder({ order: { ...withOrder().order, status: "cancelled" } }),
    );
    paystack.verifyTransaction.mockResolvedValue({
      status: "success",
      amount: 150000,
      id: 99,
    });
    paystack.refundTransaction.mockResolvedValue({ status: "success" });
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    await service.handleWebhook(body(), "sig");

    expect(paystack.refundTransaction).toHaveBeenCalledWith("order_7_abc");
    expect(ordersRepository.update).not.toHaveBeenCalled();
    expect(sendPaymentRefundedEmail).toHaveBeenCalledTimes(1);
    expect(paymentsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "refunded" }) }),
    );
  });

  it("marks refund_failed and skips the email when the refund call fails", async () => {
    paystack.isValidSignature.mockReturnValue(true);
    paymentsRepository.findOne.mockResolvedValue(
      withOrder({ order: { ...withOrder().order, status: "cancelled" } }),
    );
    paystack.verifyTransaction.mockResolvedValue({
      status: "success",
      amount: 150000,
      id: 99,
    });
    paystack.refundTransaction.mockRejectedValue(new Error("Paystack down"));
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    await service.handleWebhook(body(), "sig");

    expect(sendPaymentRefundedEmail).not.toHaveBeenCalled();
    expect(paymentsRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "refund_failed" }),
      }),
    );
  });
});

describe("verifyPayment", () => {
  it("throws 404 when the order is not the user's", async () => {
    ordersRepository.findOne.mockResolvedValue(null);

    await expect(service.verifyPayment(3, 7)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("throws 404 when no payment has been started", async () => {
    ordersRepository.findOne.mockResolvedValue({ id: 7, payment: null });

    await expect(service.verifyPayment(3, 7)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("finalises a successful charge and returns the updated status", async () => {
    // 1st findOne: ownership + reference. 2nd findOne (getPaymentForOrder): status
    ordersRepository.findOne
      .mockResolvedValueOnce({ id: 7, payment: { reference: "order_7_abc" } })
      .mockResolvedValueOnce({ id: 7, payment: { id: 10, status: "success" } });
    // finalizeSuccessfulCharge path
    paymentsRepository.findOne.mockResolvedValue(withOrder());
    paystack.verifyTransaction.mockResolvedValue({
      status: "success",
      amount: 150000,
      id: 99,
    });
    ordersRepository.updateMany.mockResolvedValue({ count: 1 });
    paymentsRepository.update.mockResolvedValue({ id: 10 });

    const result = await service.verifyPayment(3, 7);

    expect(paystack.verifyTransaction).toHaveBeenCalledWith("order_7_abc");
    expect(ordersRepository.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 7, status: "pending" },
        data: { status: "paid" },
      }),
      expect.anything(),
    );
    expect(result).toEqual({ id: 10, status: "success" });
  });

  it("returns pending without finalising when the charge is not yet paid", async () => {
    ordersRepository.findOne
      .mockResolvedValueOnce({ id: 7, payment: { reference: "order_7_abc" } })
      .mockResolvedValueOnce({ id: 7, payment: { id: 10, status: "pending" } });
    paymentsRepository.findOne.mockResolvedValue(withOrder());
    paystack.verifyTransaction.mockResolvedValue({ status: "abandoned" });

    const result = await service.verifyPayment(3, 7);

    expect(ordersRepository.update).not.toHaveBeenCalled();
    expect(result).toEqual({ id: 10, status: "pending" });
  });
});

describe("getPaymentForOrder", () => {
  it("throws 404 when the order is not the user's", async () => {
    ordersRepository.findOne.mockResolvedValue(null);

    await expect(service.getPaymentForOrder(3, 7)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("throws 404 when no payment has been started", async () => {
    ordersRepository.findOne.mockResolvedValue({ id: 7, payment: null });

    await expect(service.getPaymentForOrder(3, 7)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("returns the payment when one exists", async () => {
    ordersRepository.findOne.mockResolvedValue({
      id: 7,
      payment: { id: 10, status: "success" },
    });

    const result = await service.getPaymentForOrder(3, 7);

    expect(result).toEqual({ id: 10, status: "success" });
  });
});
