
import mongoose from "mongoose";
import Notification from "../../model/notificationModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import * as notificationRepository from "../../repository/notificationRepository.js";
import * as barberBreakRepository from "../../repository/barberBreakRepository.js";
import { getIO } from "../../config/socket.js";
import { sendExpoPushNotification } from "./expoPushService.js";

const REMINDER_TYPE = "APPOINTMENT_REMINDER_1H";

const getAppointmentDateTime = (booking) => {
  const date = new Date(booking.bookingDate)
    .toISOString()
    .slice(0, 10);

  const [hours, minutes] = booking.startTime
    .split(":")
    .map(Number);

  return new Date(
    `${date}T${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:00+05:00`
  );
};

const getRecipients = (booking) => [
  booking.customerId,
  booking.barberId,
].filter(Boolean);

const emitNotification = (notification) => {
  const io = getIO();
  io.to(`user:${notification.userId}`).emit(
    "new_notification",
    {
      success: true,
      data: notification,
    }
  );
};

// ======================================
// BOOKING CONFIRMATION
// ======================================

export const notifyBookingConfirmed = async (booking) => {
  try {
    const recipients = getRecipients(booking);

    for (const userId of recipients) {
      const result = await createConfirmationNotification(
        userId,
        booking
      );

      if (result) {
        emitNotification(result);
        await sendExpoPushNotification(result);
      }
    }

    await scheduleAppointmentReminder(booking);

  } catch (error) {
    // Notification failure must not fail booking confirmation.
    console.error(
      "Booking confirmation notification error:",
      error.message
    );
  }
};

const createConfirmationNotification = async (
  userId,
  booking
) => {
  try {
    const notification = await Notification.create({
      userId,
      bookingId: booking._id,
      type: "BOOKING_CONFIRMED",
      title: "Booking Confirmed",
      message: `Your TRIMLY appointment has been confirmed for ${booking.startTime}.`,
      data: {
        bookingId: String(booking._id),
        appointmentCode: booking.appointmentCode,
        startTime: booking.startTime,
      },
      status: "SENT",
      sentAt: new Date(),
    });

    return notification.toObject();
  } catch (error) {
    if (error.code === 11000) {
      return null;
    }

    throw error;
  }
};

// ======================================
// SCHEDULE 1-HOUR REMINDER
// ======================================

export const scheduleAppointmentReminder = async (booking) => {
  try {
    const appointmentAt = getAppointmentDateTime(booking);

    if (
      Number.isNaN(appointmentAt.getTime()) ||
      appointmentAt <= new Date()
    ) {
      return;
    }

    const reminderAt = new Date(
      appointmentAt.getTime() - 60 * 60 * 1000
    );

    // If booking is confirmed less than one hour before,
    // send the reminder as soon as possible.
    const scheduledAt =
      reminderAt <= new Date() ? new Date() : reminderAt;

    const recipients = [booking.customerId].filter(Boolean);

    for (const userId of recipients) {
      const existing = await Notification.findOne({
        userId,
        bookingId: booking._id,
        type: REMINDER_TYPE,
      });

      if (!existing) {
        try {
          await Notification.create({
            userId,
            bookingId: booking._id,
            type: REMINDER_TYPE,
            title: "Appointment Reminder",
            message: `Your TRIMLY appointment is scheduled for ${booking.startTime}. Please arrive on time.`,
            data: {
              bookingId: String(booking._id),
              appointmentCode: booking.appointmentCode,
              startTime: booking.startTime,
            },
            scheduledAt,
            status: "SCHEDULED",
          });
        } catch (error) {
          if (error.code !== 11000) throw error;
        }

        continue;
      }

      // Never repeat an already delivered reminder.
      if (
        ["SENT", "PROCESSING"].includes(existing.status)
      ) {
        continue;
      }

      // Update pending reminder after rescheduling.
      await Notification.updateOne(
        {
          _id: existing._id,
          status: { $in: ["SCHEDULED", "CANCELLED"] },
        },
        {
          $set: {
            scheduledAt,
            status: "SCHEDULED",
            isRead: false,
            readAt: null,
            sentAt: null,
            message: `Your TRIMLY appointment is scheduled for ${booking.startTime}. Please arrive on time.`,
            data: {
              bookingId: String(booking._id),
              appointmentCode: booking.appointmentCode,
              startTime: booking.startTime,
            },
          },
        }
      );
    }
  } catch (error) {
    console.error(
      "Reminder scheduling error:",
      error.message
    );
  }
};

// ======================================
// OFF-PEAK AND BREAK NOTIFICATIONS
// ======================================

// Saves a notification and delivers it at once. Never fails the caller.
const sendNow = async (userId, bookingId, type, title, message, data) => {
  try {
    const { notification, created } =
      await notificationRepository.createNotification({
        userId,
        bookingId,
        type,
        title,
        message,
        data,
        status: "SENT",
        sentAt: new Date(),
      });
    if (!created) return;

    const plain = notification.toObject();
    try {
      emitNotification(plain);
    } catch (socketError) {
      console.error("Notification socket error:", socketError.message);
    }
    await sendExpoPushNotification(plain);
  } catch (error) {
    console.error(`${type} notification error:`, error.message);
  }
};

const bookingDay = (booking) =>
  new Date(booking.bookingDate).toISOString().slice(0, 10);

const bookingData = (booking) => ({
  bookingId: String(booking._id),
  appointmentCode: booking.appointmentCode,
  startTime: booking.startTime,
});

export const notifyOffPeakRequest = (booking) =>
  sendNow(
    booking.barberId,
    booking._id,
    "OFF_PEAK_REQUEST",
    "New booking request",
    `Paid request for ${bookingDay(booking)} at ${booking.startTime}. Please respond at least 1 hour before.`,
    bookingData(booking),
  );

export const notifyOffPeakRejected = (booking) =>
  sendNow(
    booking.customerId,
    booking._id,
    "OFF_PEAK_REJECTED",
    "Booking rejected",
    `Your request for ${bookingDay(booking)} at ${booking.startTime} was rejected. Your deposit will be refunded.`,
    bookingData(booking),
  );

export const notifyOffPeakCancelled = (booking) =>
  sendNow(
    booking.customerId,
    booking._id,
    "OFF_PEAK_CANCELLED",
    "Booking cancelled",
    `The barber did not respond to your request for ${bookingDay(booking)} at ${booking.startTime}. Your deposit will be refunded.`,
    bookingData(booking),
  );

// Sends a due "barber is back" reminder, or moves it if a new break is running.
const deliverBreakReminder = async (claimed) => {
  const now = new Date();
  const [date, time] = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Karachi",
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(now)
    .split(" ");

  const [running] = await barberBreakRepository.findActiveBreaksForProfiles(
    [claimed.data.barberProfileId],
    date,
    time,
  );

  const sent = await Notification.findOneAndUpdate(
    { _id: claimed._id, status: "PROCESSING" },
    running
      ? {
          $set: {
            status: "SCHEDULED",
            scheduledAt: new Date(`${date}T${running.endTime}:00+05:00`),
          },
        }
      : { $set: { status: "SENT", sentAt: now } },
    { returnDocument: "after" },
  );

  if (sent && !running) {
    try {
      emitNotification(sent.toObject());
    } catch (socketError) {
      console.error("Notification socket error:", socketError.message);
    }
    await sendExpoPushNotification(sent.toObject());
  }
};

// ======================================
// PROCESS DUE REMINDERS
// ======================================

export const processDueNotifications = async () => {
  const now = new Date();

  const dueNotifications = await Notification.find({
    status: "SCHEDULED",
    scheduledAt: { $lte: now },
  })
    .sort({ scheduledAt: 1 })
    .limit(50)
    .select("_id");

  for (const item of dueNotifications) {
    let claimed;

    try {
      // Atomic claim prevents multiple workers processing same item.
      claimed = await Notification.findOneAndUpdate(
        {
          _id: item._id,
          status: "SCHEDULED",
          scheduledAt: { $lte: new Date() },
        },
        {
          $set: {
            status: "PROCESSING",
          },
        },
        {
          new: true,
        }
      );

      if (!claimed) continue;

      if (claimed.type === "BREAK_OVER") {
        await deliverBreakReminder(claimed);
        continue;
      }

      const booking = await Booking.findOne({
        _id: claimed.bookingId,
        deletedAt: null,
      }).populate("statusId", "name").lean();

      if (
        !booking ||
        booking.statusId?.name !== "CONFIRMED"
      ) {
        await Notification.updateOne(
          { _id: claimed._id, status: "PROCESSING" },
          {
            $set: { status: "CANCELLED" },
          }
        );

        continue;
      }

      const appointmentAt = getAppointmentDateTime(booking);

      if (appointmentAt <= new Date()) {
        await Notification.updateOne(
          { _id: claimed._id, status: "PROCESSING" },
          {
            $set: { status: "CANCELLED" },
          }
        );

        continue;
      }

      const io = getIO();

      const sentNotification = await Notification.findOneAndUpdate(
        {
          _id: claimed._id,
          status: "PROCESSING",
        },
        {
          $set: {
            status: "SENT",
            sentAt: new Date(),
          },
        },
        {
          new: true,
        }
      );

      if (sentNotification) {
        emitNotification(sentNotification.toObject());

        await sendExpoPushNotification(
          sentNotification.toObject()
        );
      }

    } catch (error) {
      console.error(
        "Due notification processing error:",
        error.message
      );

      // Release claimed notification for the next cron cycle.
      if (claimed) {
        await Notification.updateOne(
          {
            _id: claimed._id,
            status: "PROCESSING",
          },
          {
            $set: {
              status: "SCHEDULED",
              scheduledAt: new Date(Date.now() + 60 * 1000),
            },
          }
        ).catch((updateError) => {
          console.error(
            "Notification recovery failed:",
            updateError.message
          );
        });
      }
    }
  }
};

// ======================================
// CANCEL PENDING REMINDERS
// ======================================

export const cancelPendingBookingReminders = async (
  bookingId
) => {
  if (!mongoose.Types.ObjectId.isValid(bookingId)) {
    return;
  }

  await Notification.updateMany(
    {
      bookingId,
      type: REMINDER_TYPE,
      status: "SCHEDULED",
    },
    {
      $set: {
        status: "CANCELLED",
      },
    }
  );
};
