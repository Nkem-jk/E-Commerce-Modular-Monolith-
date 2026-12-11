const request = require("supertest");
// Mock the queues so this test doesn't need Redis (same idea as app.test.js)
jest.mock("./shared/queue/emailQueue", () => ({
  emailQueue: { name: "email" },
  sendWelcomeEmail: jest.fn(),
  sendPasswordResetEmail: jest.fn(),
  sendOrderConfirmationEmail: jest.fn(),
  sendPaymentConfirmationEmail: jest.fn(),
  sendPaymentRefundedEmail: jest.fn(),
  sendOrderExpiredEmail: jest.fn(),
  sendPaymentMismatchAlert: jest.fn(),
  sendAdminInviteEmail: jest.fn(),
}));

jest.mock("./shared/queue/orderExpiryQueue", () => ({
  orderExpiryQueue: { name: "order-expiry" },
  scheduleOrderExpiry: jest.fn(),
  cancelOrderExpiry: jest.fn(),
}));

// Fake dashboard router: this test is about the password gate, not Bull-Board's own page
jest.mock("./shared/queue/bullBoard", () => {
  const express = require("express");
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

  beforeAll(() => {
    process.env.BULL_BOARD_USER = "testuser";
    process.env.BULL_BOARD_PASSWORD = "testpass";
    jest.resetModules(); // Clear the require cache so the app picks up the new env vars
    app = require("./app");
  });

 it("lets the request through with valid credentials", async () => {
    const res = await request(app).get("/admin/queues");

    expect(res.status).toBe(401);
    expect(res.headers["www-authenticate"]).toMatch(/Basic/);
  });

  it("rejects wrong credentials", async () => {
    const res = await request(app).get('/admin/queues').auth('wronguser', 'wrongpass');

    expect(res.status).toBe(401);
  });

  it ("serves the dashboard with valid credentials", async () => {
    const res = await request(app).get('/admin/queues').auth('testuser', 'testpass');

    expect(res.status).toBe(200);
  });
});
