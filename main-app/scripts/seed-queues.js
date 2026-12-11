#!/usr/bin/env node
/*
 * Dev-only: push sample jobs onto the BullMQ queues so Bull-Board
 * (http://localhost:3000/admin/queues) shows a realistic mix of states.
 *
 * Run from the main-app folder:
 *   node scripts/seed-queues.js
 *
 * What you'll see depends on what's running:
 *   - Redis only            -> email jobs sit in "waiting", expiry jobs in "delayed"
 *   - + workers + email-svc -> valid email jobs flow to "completed",
 *                              the bad-type job lands in "failed"
 */
require("dotenv").config();
if (process.env.NODE_ENV === "production") {
  console.error("[seed] refusing to run in production");
  process.exit(1);
}

const { emailQueue, EMAIL_QUEUE } = require("../src/shared/queue/emailQueue");
const {
  orderExpiryQueue,
  scheduleOrderExpiry,
} = require("../src/shared/queue/orderExpiryQueue");

const { randomUUID } = require("crypto");

async function main() {
  console.log("[seed] adding sample jobs...\n");

  // --- email queue: a spread of real job types -----------------------------
  const emailJobs = [
    { type: "welcome", to: "ada@example.com", data: { name: "Ada" } },
    {
      type: "password_reset",
      to: "grace@example.com",
      data: { name: "Grace", resetUrl: "https://shop.test/reset/abc123" },
    },
    {
      type: "order_confirmation",
      to: "linus@example.com",
      data: {
        name: "Linus",
        orderId: 1001,
        total: 450000,
        items: [{ name: "Keyboard", quantity: 1, price: 450000 }],
      },
    },
  ];

  for (const job of emailJobs) {
    await emailQueue.add("send-email", job, { jobId: randomUUID() });
    console.log(`[seed] email   -> queued ${job.type} to ${job.to}`);
  }

  // A deliberately invalid type: the worker rejects it as unrecoverable,
  // so it shows up under "failed" (no retries wasted).
  await emailQueue.add(
    "send-email",
    { type: "not_a_real_type", to: "oops@example.com", data: {} },
    { jobId: randomUUID() },
  );
  console.log("[seed] email   -> queued BAD job (expect it in 'failed')");

  // A delayed email so you can watch it move out of "delayed" after ~20s.
  await emailQueue.add(
    "send-email",
    { type: "welcome", to: "delayed@example.com", data: { name: "Later" } },
    { jobId: randomUUID(), delay: 20_000 },
  );
  console.log("[seed] email   -> queued delayed welcome (fires in 20s)");

  // --- order-expiry queue: delayed jobs (the realistic shape) --------------
  await scheduleOrderExpiry(999001, 15 * 60 * 1000); // ~15 min, like a real hold
  await scheduleOrderExpiry(999002, 30_000); // 30s, so you can watch it fire
  console.log("[seed] expiry  -> scheduled orders 999001 (15m) and 999002 (30s)");

  console.log(`\n[seed] done. Open Bull-Board and watch the "${EMAIL_QUEUE}" and "${orderExpiryQueue.name}" queues.`);

  // Close connections so the script exits cleanly.
  await emailQueue.close();
  await orderExpiryQueue.close();
  process.exit(0);
}

main().catch((err) => {
  console.error("[seed] failed:", err.message);
  process.exit(1);
});
