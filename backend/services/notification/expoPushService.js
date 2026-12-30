
import { Expo } from "expo-server-sdk";
import User from "../../model/userModel.js";
import { removePushTokenEverywhere } from "../../repository/pushTokenRepository.js";

const expo = new Expo();

// Expo only reports the real delivery result (wrong Firebase key, device gone,
// rate limit) in a receipt that is ready some time after the send. A ticket
// that says "ok" has only been accepted by Expo, not delivered.
const RECEIPT_DELAY_MS = Number(process.env.PUSH_RECEIPT_DELAY_MS ?? 120000);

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

// Reads the receipts for accepted tickets, logs every failure with its Expo
// error code, and removes tokens that no longer belong to a device. Never
// throws: this is a diagnostic and must not affect the notification itself.
export const checkPushReceipts = async (entries, client = expo) => {
  try {
    const byTicket = new Map(entries.map((entry) => [entry.ticketId, entry.token]));
    for (const ids of client.chunkPushNotificationReceiptIds([...byTicket.keys()])) {
      const receipts = await client.getPushNotificationReceiptsAsync(ids);
      for (const [ticketId, receipt] of Object.entries(receipts)) {
        if (receipt?.status !== "error") continue;
        const code = receipt.details?.error || "unknown";
        console.warn("Expo push receipt error:", code, "-", receipt.message || "no message");
        if (code === "DeviceNotRegistered") {
          await removePushTokenEverywhere(byTicket.get(ticketId));
        }
      }
    }
  } catch (error) {
    console.error("Expo push receipt check error:", error.name);
  }
};

// Route by authenticated identity and delivery time. Free text, appointment codes,
// payment amounts and the complete rebooking object belong in the signed-in inbox.
const pushData = (notice) => {
  const data = { type: notice.type, recipientId: String(notice.userId) };
  if (notice._id) data.notificationId = String(notice._id);
  if (notice.sentAt) data.sentAt = new Date(notice.sentAt).toISOString();
  if (notice.type === "QUEUE_SLOT_TAKEN" || notice.type === "QUEUE_EXPIRED") {
    if (notice.bookingId) data.queueId = String(notice.bookingId);
  } else if (notice.type === "REVIEW_NEGATIVE") {
    // bookingId is the alert id here, not a booking.
    if (notice.data?.branchId) data.branchId = String(notice.data.branchId);
    if (notice.data?.alertId) data.alertId = String(notice.data.alertId);
  } else if (notice.type !== "BREAK_OVER" && notice.bookingId) {
    data.bookingId = String(notice.bookingId);
    // Lets the owner app open the right salon for a substitute request.
    if (
      (notice.type === "SUBSTITUTE_NEEDED" || notice.type === "REVIEW_REQUESTED") &&
      notice.data?.branchId
    ) {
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
  REVIEW_REQUESTED: "Open Trimly to rate your visit.",
  REVIEW_NEGATIVE: "Open Trimly to see your salon's review trend.",
};

export const sendExpoPushNotification = async (notification) => {
  try {
    const user = await User.findOne({ _id: notification.userId, deletedAt: null })
      .select("_id pushTokens")
      .lean();

    if (!user?.pushTokens?.length) {
      console.log(`Push skipped: user ${notification.userId} has no device token (${notification.type}).`);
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
      // A booking request rings with its own sound, on its own Android channel.
      sound: notification.type === "BOOKING_REQUEST" ? "booking_request.wav" : "default",
      title: notification.title,
      body: previews[notification.type] || "Open Trimly to view this update.",
      data: pushData(notification),
      channelId: notification.type === "BOOKING_REQUEST" ? "booking-requests" : "default",
      priority: "high",
    }));

    const chunks = expo.chunkPushNotifications(messages);

    for (const chunk of chunks) {
      try {
        const tickets = await expo.sendPushNotificationsAsync(chunk);

        const pending = [];
        tickets.forEach((ticket, index) => {
          if (ticket.status === "error") {
            console.warn("Expo push ticket error:", ticket.details?.error || "unknown", "-", ticket.message || "no message");
          } else if (ticket.id) {
            pending.push({ ticketId: ticket.id, token: chunk[index]?.to });
          }
        });

        if (pending.length && RECEIPT_DELAY_MS > 0) {
          setTimeout(() => checkPushReceipts(pending), RECEIPT_DELAY_MS).unref();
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
