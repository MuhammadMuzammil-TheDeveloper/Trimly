import express from "express";
import authenticate from "../middleware/Auth.js";

import {
  createConversation,
  getMyConversations,
  getChatHistory,
  sendMessage,
  markAsRead,
  getChatAccess,
  getBookingDetails,
} from "../controller/chatController.js";
import salonChatRoute from "./salonChatRoute.js";

const router = express.Router();

router.use(authenticate);

// Customer-salon conversations (registered before the /:bookingId routes)
router.use("/conversations", salonChatRoute);

router.get("/my-conversations", getMyConversations);

router.get("/:bookingId/access", getChatAccess);

router.get("/:bookingId/booking-details", getBookingDetails);

router.post("/:bookingId", createConversation);

router.get("/:bookingId/messages", getChatHistory);

router.post("/:bookingId/messages", sendMessage);

router.patch("/:bookingId/read", markAsRead);

export default router;