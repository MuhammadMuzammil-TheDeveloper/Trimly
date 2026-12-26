
import { Expo } from "expo-server-sdk";
import User from "../../model/userModel.js";
import { removePushTokenEverywhere } from "../../repository/pushTokenRepository.js";

const expo = new Expo();

// Tokens Expo reports as no longer belonging to a device (app removed,
// permission turned off, new phone). Tickets come back in message order.
export const findDeadTokens = (messages, tickets) =>
  messages
    .filter(
      (_, index) =>
        tickets[index]?.status === "error" &&
        tickets[index]?.details?.error === "DeviceNotRegistered"
    )
    .map((message) => message.to);

// Route by authenticated identity and delivery time. Free text, appointment codes,
// payment amounts and the complete rebooking object belong in the signed-in inbox.
const pushData = (notice) => {
  const data = { type: notice.type, recipientId: String(notice.userId) };
  if (notice._id) data.notificationId = String(notice._id);
  if (notice.sentAt) data.sentAt = new Date(notice.sentAt).toISOString();
  if (notice.type === "QUEUE_SLOT_TAKEN" || notice.type === "QUEUE_EXPIRED") {
    if (notice.bookingId) data.queueId = String(notice.bookingId);
  } else if (notice.type !== "BREAK_OVER" && notice.bookingId) {
    data.bookingId = String(notice.bookingId);
    // Lets the owner app open the right salon for a substitute request.
    if (notice.type === "SUBSTITUTE_NEEDED" && notice.data?.branchId) {
      data.branchId = String(notice.data.branchId);
    }
    if (notice.type === "QUEUE_PROMOTED" && notice.data?.queueId) {
      data.queueId = String(notice.data.queueId);
    }
  }
  if (notice.data?.recipientRole) data.recipientRole = String(notice.data.recipientRole);
  return data;
};

const previews = {
  BOOKING_REQUEST: "Open Trimly now to respond to this request.",
  BOOKING_ACCEPTED: "Open Trimly now to check the deposit deadline.",
  OFF_PEAK_REQUEST: "Open Trimly to review the booking request.",
  RESCHEDULE_REQUESTED: "Open Trimly to review the proposed time.",
  LOYALTY_EARNED: "Open Trimly to see your loyalty points.",
};

export const sendExpoPushNotification = async (notification) => {
  try {
    const user = await User.findOne({ _id: notification.userId, deletedAt: null })
      .select("_id pushTokens")
      .lean();

    if (!user?.pushTokens?.length) {
      return;
    }

    // A duplicate legacy entry must not send two alerts to one device.
    const validTokens = [...new Set(user.pushTokens
      .map((device) => device?.token)
      .filter((token) => typeof token === "string" && Expo.isExpoPushToken(token)))];

    if (!validTokens.length) {
      console.log("No valid Expo Push Tokens found.");
      return;
    }

    const messages = validTokens.map((token) => ({
      to: token,
      sound: "default",
      title: notification.title,
      body: previews[notification.type] || "Open Trimly to view this update.",
      data: pushData(notification),
      channelId: "default",
      priority: "high",
    }));

    const chunks = expo.chunkPushNotifications(messages);

    for (const chunk of chunks) {
      try {
        const tickets = await expo.sendPushNotificationsAsync(chunk);

        for (const ticket of tickets) {
          if (ticket.status === "error") {
            console.warn("Expo push ticket error:", ticket.details?.error || "unknown");
          }
        }

        for (const token of findDeadTokens(chunk, tickets)) {
          await removePushTokenEverywhere(token);
        }
      } catch (error) {
        console.error("Expo push sending error:", error.name);
      }
    }
  } catch (error) {
    console.error("Expo notification service error:", error.name);
  }
};
