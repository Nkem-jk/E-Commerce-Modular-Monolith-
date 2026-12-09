const { Router } = require("express");
const { authenticate, authorize } = require("../../shared/middlewares/auth");
const validate = require("../../shared/middlewares/validate");
const controller = require("./admin.controller");
const schemas = require("./admin.validation");

const router = Router();

router.post("/invites", authenticate, authorize("admins:invite"), validate(schemas.invite), controller.inviteAdmin);

router.post("/invites/accept", validate(schemas.acceptInvite), controller.acceptInvite);

router.get("/orders", authenticate, authorize("orders:read"), validate(schemas.listOrders), controller.getAllOrders);

module.exports = router;