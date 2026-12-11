import { Router } from "express";
import { authenticate } from "../../shared/middlewares/auth.js";
import validate from "../../shared/middlewares/validate.js";
import * as controller from "./payments.controller.js";
import { orderIdParams } from "./payments.validation.js";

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

export default router;
