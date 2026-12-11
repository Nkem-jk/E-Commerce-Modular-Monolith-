import { Router } from "express";
import { authenticate, authorize } from "../../shared/middlewares/auth.js";
import validate from "../../shared/middlewares/validate.js";
import * as controller from "./admin.controller.js";
import schemas from "./admin.validation.js";

const router = Router();

router.post("/invites", authenticate, authorize("admins:invite"), validate(schemas.invite), controller.inviteAdmin);

router.post("/invites/accept", validate(schemas.acceptInvite), controller.acceptInvite);

router.get("/orders", authenticate, authorize("orders:read"), validate(schemas.listOrders), controller.getAllOrders);

export default router;