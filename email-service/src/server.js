import "dotenv/config";

import app from "./app.js";
import prisma from "./shared/config/db.js";

const PORT = process.env.PORT || 5001;
const server = app.listen(PORT, () => console.log(`Email service running on port ${PORT}`));

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));