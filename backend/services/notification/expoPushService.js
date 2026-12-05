
import { Expo } from "expo-server-sdk";
import User from "../../model/userModel.js";

const expo = new Expo();

export const sendExpoPushNotification = async (notification) => {
  try {
    const user = await User.findById(notification.userId)
      .select("pushTokens")
      .lean();

    if (!user?.pushTokens?.length) {
      return;
    }

    const validTokens = user.pushTokens.filter(({ token }) =>
      Expo.isExpoPushToken(token)
    );

    if (!validTokens.length) {
      console.log("No valid Expo Push Tokens found.");
      return;
    }

    const messages = validTokens.map(({ token }) => ({
      to: token,
      sound: "default",
      title: notification.title,
      body: notification.message,
      data: {
        notificationId: String(notification._id),
        bookingId: String(notification.bookingId),
        type: notification.type,
        ...(notification.data || {}),
      },
      channelId: "default",
      priority: "high",
    }));

    const chunks = expo.chunkPushNotifications(messages);

    for (const chunk of chunks) {
      try {
        const tickets = await expo.sendPushNotificationsAsync(chunk);

        console.log("Expo push tickets:", tickets);
      } catch (error) {
        console.error("Expo push sending error:", error.message);
      }
    }
  } catch (error) {
    console.error("Expo notification service error:", error.message);
  }
};
