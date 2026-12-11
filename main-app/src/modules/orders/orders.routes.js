import { Router } from "express";
import { authenticate } from "../../shared/middlewares/auth.js";
import validate from "../../shared/middlewares/validate.js";
import * as controller from "./orders.controller.js";
import { orderIdParams } from "./orders.validation.js";

const router = Router();

router.post("/", authenticate, controller.checkout);
router.get("/", authenticate, controller.getMyOrders);
router.get("/:id", authenticate, validate(orderIdParams), controller.getMyOrder);
router.put("/:id/cancel", authenticate, validate(orderIdParams), controller.cancelOrder);

export default router;