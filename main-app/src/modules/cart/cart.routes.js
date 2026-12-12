import { Router } from "express";
import { authenticate } from "../../shared/middlewares/auth.js";
import validate from "../../shared/middlewares/validate.js";
import schemas from "./cart.validation.js";
import * as controller from "./cart.controller.js";

const router = Router();

router.get("/", authenticate, controller.getCart);
router.post("/", authenticate, validate(schemas.add), controller.addToCart);
router.put("/:productId", authenticate, validate(schemas.update), controller.updateQuantity);
router.delete("/:productId", authenticate, controller.removeFromCart);

export default router;