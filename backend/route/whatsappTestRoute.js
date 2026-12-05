import express from "express";
import {
  sendWhatsAppTestMessage,
  getWhatsAppReminderLogs,
  triggerWhatsAppReminderTest,
} from "../controller/whatsappTestController.js";

const router = express.Router();

router.post("/test-reminder/:bookingId", triggerWhatsAppReminderTest);

router.post("/test", sendWhatsAppTestMessage);
router.get("/reminders/:bookingId", getWhatsAppReminderLogs);

export default router;
