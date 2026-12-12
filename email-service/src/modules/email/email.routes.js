import { Router } from "express";
import * as controller from "./email.controller.js";
import schemas from "./email.validation.js";
import validate from "../../shared/middlewares/validate.js";
import apiKey from "../../shared/middlewares/apiKey.js";

const router = Router();

router.post('/send', apiKey, validate(schemas.send), controller.send);

export default router;

