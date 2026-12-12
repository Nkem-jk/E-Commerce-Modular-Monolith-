import { vi, describe, it, expect } from "vitest";

// Imports run before normal code, so the env vars are set inside vi.hoisted
vi.hoisted(() => {
  process.env.INTERNAL_API_KEY = "test-key";
  process.env.EMAIL_FROM = "Test <test@example.com>";
});

import request from "supertest";

vi.mock("../../shared/config/resend.js", () => ({ default: {
  emails: { send: vi.fn() },
} }));

vi.mock("./email.repository.js", () => ({ default: {
  findOne: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
} }));




import resend from "../../shared/config/resend.js";
import repo from "./email.repository.js";
import app from "../../app.js";

const URL = "/api/v1/email/send";
const welcome = {
  type: "welcome",
  to: "ada@example.com",
  jobId: "1",
  data: { name: "Ada" },
};

describe("POST /api/v1/email/send", () => {
  it("rejects requests without an API Key", async () => {
    const res = await request(app).post(URL).send(welcome);

    expect(res.status).toBe(401);

    expect(resend.emails.send).not.toHaveBeenCalled();
  });

  it("rejects an unknown email type", async () => {
    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send({ ...welcome, type: "newsletter" });
    expect(res.status).toBe(400);
  });

  it("rejects data that does not match the type", async () => {
    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send({ ...welcome, type: "password_reset" }); // missing resetUrl
    expect(res.status).toBe(400);
  });

  it("accepts a payment_confirmation email and renders its subject", async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockResolvedValue({ id: 5 });
    resend.emails.send.mockResolvedValue({ data: { id: "re_5" }, error: null });
    repo.update.mockResolvedValue({ id: 5, status: "sent" });

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send({
        type: "payment_confirmation",
        to: "ada@example.com",
        jobId: "pc1",
        data: {
          name: "Ada",
          orderId: 7,
          total: 150000,
          reference: "order_7_abc",
          items: [{ name: "Shoe", quantity: 2, price: 75000 }],
        },
      });

    expect(res.status).toBe(200);
    expect(resend.emails.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "ada@example.com",
        subject: "Payment received for order #7",
      }),
      { idempotencyKey: "payment_confirmation/pc1" },
    );
  });

  it("accepts a payment_mismatch ops alert and renders its subject", async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockResolvedValue({ id: 6 });
    resend.emails.send.mockResolvedValue({ data: { id: "re_6" }, error: null });
    repo.update.mockResolvedValue({ id: 6, status: "sent" });

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send({
        type: "payment_mismatch",
        to: "ops@example.com",
        jobId: "pm1",
        data: {
          orderId: 7,
          reference: "order_7_abc",
          expected: 150000,
          paid: 500,
          customerEmail: "ada@example.com",
        },
      });

    expect(res.status).toBe(200);
    expect(resend.emails.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "ops@example.com",
        subject: "[action needed] Payment amount mismatch on order #7",
      }),
      { idempotencyKey: "payment_mismatch/pm1" },
    );
  });

  it("rejects a payment_refunded email missing its reference", async () => {
    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send({
        type: "payment_refunded",
        to: "ada@example.com",
        data: { name: "Ada", orderId: 7, amount: 150000 }, // no reference
      });

    expect(res.status).toBe(400);
    expect(resend.emails.send).not.toHaveBeenCalled();
  });

  it("sends the email and logs it", async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockResolvedValue({ id: 1 });
    resend.emails.send.mockResolvedValue({
      data: { id: "re_123" },
      error: null,
    });
    repo.update.mockResolvedValue({
      id: 1,
      status: "sent",
      providerId: "re_123",
    });

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send(welcome);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe("sent");
    expect(resend.emails.send).toHaveBeenCalledWith(
      expect.objectContaining({ to: "ada@example.com", subject: "Welcome!" }),
      { idempotencyKey: "welcome/1" },
    );
  });

  it("does not resend a job that already succeeded", async () => {
    repo.findOne
      .mockResolvedValueOnce({ id: 1, status: "sent" })
      .mockResolvedValueOnce({ id: 1, status: "sent", jobId: "1" });

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send(welcome);

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/already sent/);
    expect(resend.emails.send).not.toHaveBeenCalled();
  });

  it("returns 422 and marks the log failed on a permanent Resend error", async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockResolvedValue({ id: 2 });
    resend.emails.send.mockResolvedValue({
      data: null,
      error: {
        name: "invalid_from_address",
        message: "Invalid from address",
        statusCode: 422,
      },
    });
    repo.update.mockResolvedValue({ id: 2 });

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send(welcome);

    expect(res.status).toBe(422);
    expect(repo.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "failed" }),
      }),
    );
  });

  it("returns 502 and marks the log failed on a transient Resend error", async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockResolvedValue({ id: 3 });
    resend.emails.send.mockResolvedValue({
      data: null,
      error: {
        name: "internal_server_error",
        message: "Something went wrong",
        statusCode: 500,
      },
    });
    repo.update.mockResolvedValue({ id: 3 });

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send(welcome);

    expect(res.status).toBe(502);
    expect(repo.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "failed" }),
      }),
    );
  });

  it("returns 502 when the send throws (network/timeout)", async () => {
    repo.findOne.mockResolvedValue(null);
    repo.create.mockResolvedValue({ id: 4 });
    resend.emails.send.mockRejectedValue(new Error("socket hang up"));
    repo.update.mockResolvedValue({ id: 4 });

    const res = await request(app)
      .post(URL)
      .set("x-api-key", "test-key")
      .send(welcome);

    expect(res.status).toBe(502);
  });
});
