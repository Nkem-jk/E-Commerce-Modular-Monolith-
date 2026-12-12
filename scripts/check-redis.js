#!/usr/bin/env node
import { fileURLToPath as __fileURLToPath } from "node:url";
import { dirname as __dirnameOf } from "node:path";
/*
 * Pre-flight check: is Redis reachable before we start the services?
 *
 * The app uses Redis (via BullMQ) for the order-expiry and email queues. When
 * it is down, services still boot but emails never send and the precise
 * delayed-cancel never fires, which is confusing to debug. This fails fast with
 * a clear message instead.
 *
 * Deliberately dependency-free (raw TCP, no redis-cli, no ioredis) so it runs
 * the same on every teammate's machine — Windows, macOS, Linux, WSL, Docker or
 * a managed/cloud Redis. It honours REDIS_URL, so whatever instance a teammate
 * points at is what gets checked.
 *
 * Skip it with SKIP_REDIS_CHECK=1 (e.g. a firewalled cloud Redis that blocks
 * this probe but the app can still reach).
 */
import net from "net";
import tls from "tls";
import fs from "fs";
import path from "path";
import os from "os";
const __dirname = __dirnameOf(__fileURLToPath(import.meta.url));

if (process.env.SKIP_REDIS_CHECK) {
  console.log("[check-redis] SKIP_REDIS_CHECK set — skipping Redis check");
  process.exit(0);
}

// Resolve REDIS_URL: the shell env wins, then main-app/.env, then the default.
function resolveRedisUrl() {
  if (process.env.REDIS_URL) return process.env.REDIS_URL.trim();

  try {
    const envPath = path.join(__dirname, "..", "main-app", ".env");
    const contents = fs.readFileSync(envPath, "utf8");
    const match = contents.match(/^\s*REDIS_URL\s*=\s*(.+?)\s*$/m);
    if (match) return match[1].replace(/^["']|["']$/g, "").trim();
  } catch {
    // no .env file — fall through to the default
  }

  return "redis://localhost:6379";
}

const rawUrl = resolveRedisUrl();

let url;
try {
  url = new URL(rawUrl);
} catch {
  console.error(`[check-redis] REDIS_URL is not a valid URL: "${rawUrl}"`);
  process.exit(1);
}

const host = url.hostname || "localhost";
const port = Number(url.port) || 6379;
const useTls = url.protocol === "rediss:";
const safeUrl = `${url.protocol}//${host}:${port}`;
const TIMEOUT_MS = 2500;

function hint() {
  const platform = os.platform();
  const lines = [
    "",
    `  Redis is not reachable at ${safeUrl}.`,
    "",
    "  Start it for your setup:",
    "    • WSL / Linux:     sudo service redis-server start   (or: redis-server)",
    "    • macOS (Homebrew): brew services start redis",
    "    • Windows native:   start Memurai, or run redis-server.exe",
    "    • Docker:           docker run -d -p 6379:6379 redis",
    "    • Managed/cloud:    set REDIS_URL in main-app/.env to your instance",
    "",
    "  Then re-run. To bypass this check: set SKIP_REDIS_CHECK=1",
    "",
  ];
  if (platform === "win32") {
    lines.splice(
      2,
      0,
      "  (On Windows, Redis often runs inside WSL — start it there, not in PowerShell.)",
    );
  }
  return lines.join("\n");
}

function fail(reason) {
  console.error(`[check-redis] ${reason}`);
  console.error(hint());
  process.exit(1);
}

// Any RESP reply (even -NOAUTH / -ERR) proves the server is up and listening,
// which is all we need to know. We only send PING once connected.
const connector = useTls ? tls.connect : net.connect;
const socket = connector(
  useTls ? { host, port, servername: host } : { host, port },
  () => {
    socket.write("PING\r\n");
  },
);

socket.setTimeout(TIMEOUT_MS);

let settled = false;
const done = (fn) => {
  if (settled) return;
  settled = true;
  socket.destroy();
  fn();
};

socket.on("data", (buf) => {
  const reply = buf.toString("utf8");
  done(() => {
    if (/PONG/i.test(reply) || reply.startsWith("+") || reply.startsWith("-")) {
      console.log(`[check-redis] Redis is reachable at ${safeUrl} ✓`);
      process.exit(0);
    }
    fail(`Unexpected reply from ${safeUrl}: ${JSON.stringify(reply)}`);
  });
});

socket.on("timeout", () =>
  done(() => fail(`Timed out connecting to ${safeUrl} after ${TIMEOUT_MS}ms`)),
);

socket.on("error", (err) =>
  done(() => fail(`Could not connect to ${safeUrl} (${err.code || err.message})`)),
);
