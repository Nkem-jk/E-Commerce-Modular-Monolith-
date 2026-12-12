import "dotenv/config";

import app from "./app.js";
import prisma from "./shared/config/db.js";
import redis from "./shared/config/redis.js";
import { emailQueue } from "./shared/queue/emailQueue.js";
import { orderExpiryQueue } from "./shared/queue/orderExpiryQueue.js";
import { startOrderExpiryWorker } from "./shared/workers/orderExpiry.worker.js";

const PORT = process.env.PORT || 3000;
const server = app.listen(PORT, () => console.log(`Main app running on port ${PORT}`));

// The order-expiry worker runs in-process because it writes to the database.
const orderExpiry = startOrderExpiryWorker();

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close();

  await orderExpiry.stop();
  await emailQueue.close();
  await orderExpiryQueue.close();
  await redis.quit();
  await prisma.$disconnect();

  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));  // Ctrl+C locally