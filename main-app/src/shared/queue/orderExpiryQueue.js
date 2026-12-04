const { Queue } = require("bullmq");
const connection = require("../config/redis");

const ORDER_EXPIRY_QUEUE = "order-expiry";

const orderExpiryQueue = new Queue(ORDER_EXPIRY_QUEUE, {
  connection,
  defaultJobOptions: {
    attempts: 5,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { age: 24 * 3600, count: 1000 },
    removeOnFail: { age: 7 * 24 * 3600 },
  },
});

const jobIdFor = (orderId) => `order-expiry-${orderId}`;

// Never throws: if Redis is down, the 5-minute sweep catches the order later
async function scheduleOrderExpiry(orderId, delayMs) {
  try {
    await orderExpiryQueue.add(
      "expire-order",
      { orderId },
      { delay: delayMs, jobId: jobIdFor(orderId) },
    );
  } catch (error) {
    console.error(
      `[order-expiry] could not schedule order ${orderId}:`,
      error.message,
    );
  }
}

// Cleanup after payment: the job would do nothing anyway, this just keeps the queue tidy
async function cancelOrderExpiry(orderId) {
  try {
    const job = await orderExpiryQueue.getJob(jobIdFor(orderId));

    if (job) await job.remove();
  } catch (err) {
    console.error(
      `[order-expiry] could not remove job for order ${orderId}:`,
      err.message,
    );
  }
}

module.exports = { orderExpiryQueue, ORDER_EXPIRY_QUEUE, scheduleOrderExpiry, cancelOrderExpiry}