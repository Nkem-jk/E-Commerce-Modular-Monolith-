const { Router } = require("express");
const { authenticate } = require("../../shared/middlewares/auth");
const validate = require("../../shared/middlewares/validate");
const controller = require("./payments.controller");
const { orderIdParams } = require("./payments.validation");

const router = Router();

// Public: Paystack posts charge events here. Verified by HMAC signature.
router.post("/webhook", controller.webhook);

router.post(
  "/orders/:orderId/initialize",
  authenticate,
  validate(orderIdParams),
  controller.initialize,
);

router.post(
  "/orders/:orderId/verify",
  authenticate,
  validate(orderIdParams),
  controller.verify,
);

router.get(
  "/orders/:orderId",
  authenticate,
  validate(orderIdParams),
  controller.getStatus,
);

module.exports = router;
