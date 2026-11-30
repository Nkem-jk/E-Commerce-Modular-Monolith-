const IORedis = require("ioredis");
const { Worker } = require("bullmq");
const { ORDER_EXPIRY_QUEUE } = require("../queue/orderExpiryQueue");
const { ORDER_STATUS } = require("../constants/statuses");
const ordersService = require("../../modules/orders/orders.service");
const ordersRepository = require("../../modules/orders/orders.repository");

// Safety-net sweep interval: catches orders whose delayed job was never
// scheduled (e.g. Redis was down at checkout) or was lost.
const SWEEP_EVERY_MS = 5 * 60 * 1000;

async function processJob(job) {
  if (job.name === "expire-order") {
    const cancelled = await ordersService.expireOrder(job.data.orderId);

    return { orderId: job.data.orderId, cancelled };
  }
}

// Find pending orders whose hold has lapsed and cancel them. expireOrder is
// idempotent, so overlapping with the delayed jobs is harmless.
async function sweepExpiredOrders() {
  try {
    const orders = await ordersRepository.findMany({
      where: {
        status: ORDER_STATUS.PENDING,
        expiresAt: { lte: new Date() },
      },
      select: { id: true },
      take: 100,
    });

    for (const order of orders) {
      await ordersService.expireOrder(order.id);
    }

    if (orders.length) {
      console.log(`[order-expiry] sweep cancelled ${orders.length} order(s)`);
    }
  } catch (err) {
    console.error("[order-expiry] sweep failed:", err.message);
  }
}

function startOrderExpiryWorker() {
  // BullMQ workers need a dedicated connection with maxRetriesPerRequest: null
  // so they keep waiting for jobs through Redis hiccups instead of crashing.
  const connection = new IORedis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null,
  });

  const worker = new Worker(ORDER_EXPIRY_QUEUE, processJob, { connection });

  worker.on("ready", () =>
    console.log(`[order-expiry] listening on "${ORDER_EXPIRY_QUEUE}" queue`),
  );
  worker.on("failed", (job, err) =>
    console.error(
      `[order-expiry] job ${job?.id} failed: ${err.message}`,
    ),
  );
  worker.on("error", (err) =>
    console.error("[order-expiry] worker error:", err.message),
  );

  // Run one sweep on startup, then on an interval. unref() so it never keeps
  // the process alive on its own.
  sweepExpiredOrders();
  const sweepTimer = setInterval(sweepExpiredOrders, SWEEP_EVERY_MS);
  sweepTimer.unref();

  async function stop() {
    clearInterval(sweepTimer);
    await worker.close();
    await connection.quit();
  }

  return { worker, stop };
}

module.exports = { startOrderExpiryWorker, SWEEP_EVERY_MS };
