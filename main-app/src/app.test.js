import { vi, describe, it, expect } from "vitest";

import request from "supertest";

// app.js loads the routes, which load the queues, which open Redis connections.
// Mock both queues so the test doesn't need Redis and Jest can exit cleanly.
vi.mock("./shared/queue/emailQueue.js", () => ({
  sendWelcomeEmail: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendOrderConfirmationEmail: vi.fn(),
  sendPaymentConfirmationEmail: vi.fn(),
  sendPaymentRefundedEmail: vi.fn(),
  sendOrderExpiredEmail: vi.fn(),
  sendPaymentMismatchAlert: vi.fn(),
}));

vi.mock("./shared/queue/orderExpiryQueue.js", () => ({
  scheduleOrderExpiry: vi.fn(),
  cancelOrderExpiry: vi.fn(),
}));

import app from "./app.js";

describe('GET /health', () => {
  it('returns 200 with status ok', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('unknown routes', () => {
  it('returns 404 from the notFound middleware', async () => {
    const res = await request(app).get('/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});