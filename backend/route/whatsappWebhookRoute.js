import express from "express";

import {
  verifyWhatsAppWebhook,
  receiveWhatsAppWebhook,
} from "../controller/whatsappWebhookController.js";

const router = express.Router();

router.get("/", verifyWhatsAppWebhook);

router.post(
  "/",
  express.raw({ type: "application/json" }),
  receiveWhatsAppWebhook,
);

export default router;