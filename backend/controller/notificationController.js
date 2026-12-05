
import mongoose from "mongoose";
import * as notificationRepository from "../repository/notificationRepository.js";
import { Expo } from "expo-server-sdk";
import * as pushTokenRepository from "../repository/pushTokenRepository.js";

const getUserId = (req) =>
  req.user?.id ?? req.user?._id ?? req.userId;

export const getMyNotifications = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(
      50,
      Math.max(1, Number(req.query.limit) || 20)
    );

    const result =
      await notificationRepository.getUserNotifications(
        userId,
        page,
        limit
      );

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    console.error("Get notifications error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getMyUnreadCount = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const count =
      await notificationRepository.getUnreadCount(userId);

    return res.status(200).json({
      success: true,
      data: { unreadCount: count },
    });
  } catch (error) {
    console.error("Unread count error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const markNotificationAsRead = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { notificationId } = req.params;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    if (!mongoose.Types.ObjectId.isValid(notificationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid notification ID",
      });
    }

    const notification =
      await notificationRepository.markNotificationRead(
        userId,
        notificationId
      );

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: "Notification not found or already read",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Notification marked as read",
      data: notification,
    });
  } catch (error) {
    console.error("Mark notification read error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const markAllNotificationsAsRead = async (req, res) => {
  try {
    const userId = getUserId(req);

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const result =
      await notificationRepository.markAllNotificationsRead(
        userId
      );

    return res.status(200).json({
      success: true,
      message: "All notifications marked as read",
      data: {
        modifiedCount: result.modifiedCount,
      },
    });
  } catch (error) {
    console.error("Mark all read error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};


export const registerMyPushToken = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { token, platform } = req.body;

    if (!token || !Expo.isExpoPushToken(token)) {
      return res.status(400).json({
        success: false,
        message: "Invalid Expo Push Token",
      });
    }

    if (!["android", "ios"].includes(platform)) {
      return res.status(400).json({
        success: false,
        message: "Platform must be android or ios",
      });
    }

    await pushTokenRepository.registerPushToken(
      userId,
      token,
      platform
    );

    return res.status(200).json({
      success: true,
      message: "Push token registered successfully",
    });
  } catch (error) {
    console.error("Register push token error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const removeMyPushToken = async (req, res) => {
  try {
    const userId = getUserId(req);
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({
        success: false,
        message: "Push token is required",
      });
    }

    await pushTokenRepository.removePushToken(
      userId,
      token
    );

    return res.status(200).json({
      success: true,
      message: "Push token removed successfully",
    });
  } catch (error) {
    console.error("Remove push token error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};
