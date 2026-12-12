import emailRoutes from "../modules/email/email.routes.js";
import { Router } from "express";

const router = Router();

router.use('/email', emailRoutes);

export default router;

