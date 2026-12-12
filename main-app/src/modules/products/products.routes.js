import { Router } from "express";
import * as controller from "./products.controller.js";
import schemas from "./products.validation.js";
import validate from "../../shared/middlewares/validate.js";
import { authenticate, authorize } from "../../shared/middlewares/auth.js";

const router = Router();

router.get("/", controller.getProducts);
router.get("/:id", controller.getProduct);
router.get("/:id/stock", controller.stockCheck);
router.post("/", authenticate, authorize("products:write"), validate(schemas.create), controller.addProduct);
router.put("/:id", authenticate, authorize("products:write"), validate(schemas.update), controller.editProduct);
router.delete("/:id", authenticate, authorize("products:write"), controller.removeProduct);

export default router;