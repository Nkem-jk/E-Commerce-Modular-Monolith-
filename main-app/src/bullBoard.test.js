import { vi, describe, it, expect, beforeAll } from "vitest";

import request from "supertest";
// Mock the queues so this test doesn't need Redis (same idea as app.test.js)
vi.mock("./shared/queue/emailQueue.js", () => ({
  emailQueue: { name: "email" },
  sendWelcomeEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendOrderConfirmationEmail: vi.fn(),
  sendPaymentConfirmationEmail: vi.fn(),
  sendPaymentRefundedEmail: vi.fn(),
  sendOrderExpiredEmail: vi.fn(),
  sendPaymentMismatchAlert: vi.fn(),
  sendAdminInviteEmail: vi.fn(),
}));

vi.mock("./shared/queue/orderExpiryQueue.js", () => ({
  orderExpiryQueue: { name: "order-expiry" },
  scheduleOrderExpiry: vi.fn(),
  cancelOrderExpiry: vi.fn(),
}));

// Fake dashboard router: this test is about the password gate, not Bull-Board's own page
vi.mock("./shared/queue/bullBoard.js", async () => {
  const express = (await import("express")).default;
  return {
    BULL_BOARD_PATH: "/admin/queues",
    createBullBoardRouter: () => {
      const router = express.Router();
      router.get("/", (_req, res) => res.status(200).send("dashboard"));
      return router;
    },
  };
});

describe("bull-board dashboard", () => {
  let app;

  beforeAll(async () => {
    process.env.BULL_BOARD_USER = "testuser";
    process.env.BULL_BOARD_PASSWORD = "testpass";
    vi.resetModules(); // Clear the require cache so the app picks up the new env vars
    app = (await import("./app.js")).default;
  });

   it("rejects requests without authentication", async () => {
    const res = await request(app).get("/admin/queues");

    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toMatch(/Basic/);
  });

  it("rejects wrong credentials", async () => {
    const res = await request(app).get('/admin/queues').auth('wronguser', 'wrongpass');

    expect(res.status).toBe(401);
  });

  it("lets the request through with valid credentials", async () => {
    const res = await request(app).get('/admin/queues').auth('testuser', 'testpass');

    expect(res.status).toBe(200);
  });
});
