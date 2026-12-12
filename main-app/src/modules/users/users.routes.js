import { Router } from "express";
import * as controller from "./users.controller.js";
import schemas from "./users.validation.js";
import validate from "../../shared/middlewares/validate.js";

const router =  Router();

router.post('/register', validate(schemas.register), controller.register);

router.post('/login', validate(schemas.login), controller.login);

router.post('/forgot-password', validate(schemas.forgotPassword), controller.forgotPassword);

router.post('/reset-password', validate(schemas.resetPassword), controller.resetPassword);

export default router;