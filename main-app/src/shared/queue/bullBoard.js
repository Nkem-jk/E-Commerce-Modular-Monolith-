import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";

import { emailQueue } from "./emailQueue.js";
import { orderExpiryQueue } from "./orderExpiryQueue.js";

const BULL_BOARD_PATH = "/admin/queues";

function createBullBoardRouter() {
  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(BULL_BOARD_PATH);

  createBullBoard({
    queues: [
      new BullMQAdapter(emailQueue),
      new BullMQAdapter(orderExpiryQueue),
    ],
    serverAdapter,
  });

  return serverAdapter.getRouter();
}

export { createBullBoardRouter, BULL_BOARD_PATH };