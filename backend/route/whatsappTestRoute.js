import express from "express";
import {
  sendWhatsAppTestMessage,
  getWhatsAppReminderLogs,
  triggerWhatsAppReminderTest,
} from "../controller/whatsappTestController.js";
import authenticate from "../middleware/Auth.js";
import { requiredRoles } from "../middleware/Access.js";
import { ROLES } from "../config/role.js";

const router = express.Router();

// These send real messages and show customer data, so only an admin may call them.
router.use(authenticate, requiredRoles(ROLES.ADMIN));

router.post("/test-reminder/:bookingId", triggerWhatsAppReminderTest);

router.post("/test", sendWhatsAppTestMessage);
router.get("/reminders/:bookingId", getWhatsAppReminderLogs);

export default router;
