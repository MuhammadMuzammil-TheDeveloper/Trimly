
import express from "express";
import authenticate from "../middleware/Auth.js";

import {
  getMyNotifications,
  getMyUnreadCount,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from "../controller/notificationController.js";

const router = express.Router();

router.use(authenticate);

router.get("/", getMyNotifications);

router.get("/unread-count", getMyUnreadCount);

router.patch("/read-all", markAllNotificationsAsRead);

router.patch("/:notificationId/read", markNotificationAsRead);

export default router;
