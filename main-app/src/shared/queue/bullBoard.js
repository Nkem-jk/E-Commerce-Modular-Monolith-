const { createBullBoard } = require('@bull-board/api');
const { BullMQAdapter } = require('@bull-board/api/bullMQAdapter');
const { ExpressAdapter } = require('@bull-board/express');

const { emailQueue } = require("./emailQueue");
const { orderExpiryQueue } = require("./orderExpiryQueue");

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

module.exports = { createBullBoardRouter, BULL_BOARD_PATH };