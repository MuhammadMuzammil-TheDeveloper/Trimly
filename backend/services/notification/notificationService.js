
import { PAYMENT_HOLD_MINUTES } from "../../config/bookingRules.js";
import mongoose from "mongoose";
import Notification from "../../model/notificationModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import * as notificationRepository from "../../repository/notificationRepository.js";
import * as barberBreakRepository from "../../repository/barberBreakRepository.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as branchRepository from "../../repository/branchRepository.js";
import { isLoyaltyAutomationEnabled } from "../../config/automation.js";
import { getRebookInfo } from "../booking/rebookService.js";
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

// The reminder text for one person: the customer or the barber of the booking.
const reminderMessage = (booking, userId) =>
  String(userId) === String(booking.barberId)
    ? `You have an appointment scheduled for ${booking.startTime}.`
    : `Your TRIMLY appointment is scheduled for ${booking.startTime}. Please arrive on time.`;

const getRecipients = (booking) => [
  booking.customerId,
  booking.barberId,
].filter(Boolean);

const emitNotification = (notification) => {
  try {
    // Previously scheduled rows may still have a code. Never send it to either role.
    const data = { ...notification.data };
    delete data.appointmentCode;
    getIO().to("user:" + notification.userId).emit("new_notification", {
      success: true,
      data: { ...notification, data },
    });
  } catch (error) {
    // A failed socket must not skip the push, second recipient or reminder.
    console.error("Notification socket error:", error.name);
  }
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
        emitStatusChange(result.userId, result.bookingId, result.type);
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
      message:
        String(userId) === String(booking.barberId)
          ? `Deposit received. The booking at ${booking.startTime} is confirmed.`
          : `Your TRIMLY appointment has been confirmed for ${booking.startTime}.`,
      data: {
        bookingId: String(booking._id),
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

    // The customer and the barber each get one reminder.
    const recipients = [booking.customerId, booking.barberId].filter(Boolean);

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
            message: reminderMessage(booking, userId),
            data: {
              bookingId: String(booking._id),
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
            message: reminderMessage(booking, userId),
            data: {
              bookingId: String(booking._id),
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
    if (!created) return { created: false };

    const plain = notification.toObject();
    emitNotification(plain);
    emitStatusChange(userId, bookingId, type);
    await sendExpoPushNotification(plain);
    return { created: true, notificationId: notification._id };
  } catch (error) {
    console.error(`${type} notification error:`, error.message);
    return { created: false, failed: true };
  }
};

const bookingDay = (booking) =>
  new Date(booking.bookingDate).toISOString().slice(0, 10);

const bookingData = (booking) => ({
  bookingId: String(booking._id),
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

// Booking details plus the selection to restore when the customer books again.
const rebookData = async (booking) => ({
  ...bookingData(booking),
  rebook: await getRebookInfo({
    ...(booking.toObject?.() ?? booking),
    serviceIds: booking.services.map((s) => s.serviceId),
  }),
});

const queueData = async (entry) => ({
  queueId: String(entry._id),
  startTime: entry.startTime,
  rebook: await getRebookInfo(entry),
});

export const notifyOffPeakRejected = async (booking, reason) =>
  sendNow(
    booking.customerId,
    booking._id,
    "OFF_PEAK_REJECTED",
    "Booking rejected",
    `Your request for ${bookingDay(booking)} at ${booking.startTime} was rejected.${reasonText(reason ?? booking.cancelReason)} Your deposit will be refunded.`,
    await rebookData(booking),
  );

export const notifyOffPeakCancelled = async (booking) =>
  sendNow(
    booking.customerId,
    booking._id,
    "OFF_PEAK_CANCELLED",
    "Booking cancelled",
    `The barber did not respond to your request for ${bookingDay(booking)} at ${booking.startTime}. Your deposit will be refunded.`,
    await rebookData(booking),
  );

// ======================================
// TIMER FLOW AND QUEUE NOTIFICATIONS
// ======================================

export const notifyBookingRequest = (booking) =>
  sendNow(
    booking.barberId,
    booking._id,
    "BOOKING_REQUEST",
    "New booking request",
    `New request for ${bookingDay(booking)} at ${booking.startTime}. Please respond within 2 minutes.`,
    bookingData(booking),
  );

export const notifyBookingRejected = async (booking) =>
  sendNow(
    booking.customerId,
    booking._id,
    "BOOKING_REJECTED",
    "Booking rejected",
    `Your request for ${bookingDay(booking)} at ${booking.startTime} was rejected.${reasonText(booking.cancelReason)} Please choose another slot or barber.`,
    await rebookData(booking),
  );

export const notifyBookingTimeout = async (booking, message) =>
  sendNow(
    booking.customerId,
    booking._id,
    "BOOKING_TIMEOUT",
    "Booking expired",
    message,
    await rebookData(booking),
  );

// The barber accepted but the customer did not pay the deposit in time.
export const notifyBarberDepositExpired = (booking) =>
  sendNow(
    booking.barberId,
    booking._id,
    "BOOKING_EXPIRED",
    "Deposit not paid",
    `The customer did not pay the deposit in time. Your ${booking.startTime} slot on ${bookingDay(booking)} is free again.`,
    bookingData(booking),
  );

export const notifyQueuePromoted = (entry, booking) =>
  sendNow(
    entry.customerId,
    booking._id,
    "QUEUE_PROMOTED",
    "Your turn",
    `Your request for ${bookingDay(booking)} at ${booking.startTime} moved from the queue to barber approval.`,
    { ...bookingData(booking), queueId: String(entry._id) },
  );

export const notifyQueueSlotTaken = async (entry) =>
  sendNow(
    entry.customerId,
    entry._id,
    "QUEUE_SLOT_TAKEN",
    "Slot already booked",
    `The ${entry.startTime} slot is already booked. Please select another slot or barber.`,
    await queueData(entry),
  );

export const notifyQueueExpired = async (entry, reason) =>
  sendNow(
    entry.customerId,
    entry._id,
    "QUEUE_EXPIRED",
    "Removed from queue",
    reason,
    await queueData(entry),
  );

// What the barber's app needs to show one request, live or read again later.
const bookingRequestPayload = (booking, customerId, details) => {
  const serviceMinutes = booking.services.reduce(
    (sum, s) => sum + s.durationMinutes,
    0,
  );
  return {
    bookingId: String(booking._id),
    customer: {
      id: String(customerId),
      name: details?.customerId?.name || "Customer",
      profilePhoto: details?.customerId?.profilePhoto || null,
    },
    branch: { name: details?.branchId?.name || "" },
    services: booking.services,
    date: bookingDay(booking),
    startTime: booking.startTime,
    endTime: booking.endTime,
    totalDuration: serviceMinutes,
    blockedDuration: serviceMinutes + booking.bufferMinutes,
    bufferMinutes: booking.bufferMinutes,
    totalAmount: booking.totalAmount,
    depositAmount: booking.depositAmount,
    holdExpiresAt: booking.holdExpiresAt,
    exceedsWorkingHours: booking.exceedsWorkingHours,
    status: "PENDING_BARBER",
  };
};

// Requests still waiting for this barber, so none is lost while the app was closed or offline.
export const getPendingBookingRequests = async (barberUserId) => {
  const rows = await bookingRepository.findPendingRequestsForBarber(barberUserId, new Date());
  return rows.map((row) => bookingRequestPayload(row, row.customerId?._id, row));
};

// Live "new request" card on the barber's screen.
export const emitNewBookingRequest = async (booking) => {
  try {
    const details = await bookingRepository.findBookingNotificationById(
      booking._id,
    );
    getIO()
      .to(`barber:${String(booking.barberId)}`)
      .emit("booking:new-request", bookingRequestPayload(booking, booking.customerId, details));
  } catch (error) {
    console.error("Booking notification error:", error.message);
  }
};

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
    emitNotification(sent.toObject());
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

// The owner gave the booking to another barber: the old barber's reminder is
// cancelled and the new barber gets one (the customer's stays).
export const moveAppointmentReminderToBarber = async (booking, previousBarberId) => {
  try {
    await Notification.updateMany(
      {
        bookingId: booking._id,
        userId: previousBarberId,
        type: REMINDER_TYPE,
        status: "SCHEDULED",
      },
      { $set: { status: "CANCELLED" } },
    );
    await scheduleAppointmentReminder(booking);
  } catch (error) {
    console.error("Reminder move error:", error.message);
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

// ======================================
// RESCHEDULE NOTIFICATIONS
// ======================================

// Like sendNow, but a repeated event for the same booking replaces the old one.
const sendRepeatable = async (userId, bookingId, type, title, message, data) => {
  try {
    const saved = await notificationRepository.upsertNotification({
      userId,
      bookingId,
      type,
      title,
      message,
      data,
      status: "SENT",
      sentAt: new Date(),
    });

    const plain = saved.toObject();
    emitNotification(plain);
    emitStatusChange(userId, bookingId, type);
    await sendExpoPushNotification(plain);
  } catch (error) {
    console.error(`${type} notification error:`, error.message);
  }
};

const proposedDay = (booking) =>
  new Date(booking.rescheduleProposedDate).toISOString().slice(0, 10);

const rescheduleData = (booking, extra = {}) => ({
  ...bookingData(booking),
  proposed: {
    date: booking.rescheduleProposedDate ? proposedDay(booking) : null,
    startTime: booking.rescheduleProposedStartTime,
    endTime: booking.rescheduleProposedEndTime,
  },
  expiresAt: booking.holdExpiresAt,
  reason: booking.rescheduleReason ?? null,
  ...extra,
});

// Off-peak customers have until 1 hour before the appointment to answer.
const answerBy = (booking) =>
  booking.isOffPeakBooking
    ? `Please answer before ${new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Karachi",
        dateStyle: "medium",
        timeStyle: "short",
        hourCycle: "h23",
      }).format(new Date(booking.holdExpiresAt))}.`
    : "Please answer within 5 minutes.";

// Call with the booking while its proposal is still stored.
export const notifyRescheduleRequested = (booking) =>
  sendRepeatable(
    booking.customerId,
    booking._id,
    "RESCHEDULE_REQUESTED",
    "New time proposed",
    `The barber asks to move your appointment from ${bookingDay(booking)} ${booking.startTime} to ${proposedDay(booking)} ${booking.rescheduleProposedStartTime}.${reasonText(booking.rescheduleReason)} ${answerBy(booking)} If you do not answer, your appointment stays as it is.`,
    rescheduleData(booking),
  );

// Call with the booking after the move, so startTime is the new time.
export const notifyRescheduleAccepted = (booking) =>
  sendRepeatable(
    booking.barberId,
    booking._id,
    "RESCHEDULE_ACCEPTED",
    "Reschedule accepted",
    `The customer accepted. The appointment is now ${bookingDay(booking)} at ${booking.startTime}.`,
    bookingData(booking),
  );

export const notifyRescheduleRejected = (booking) =>
  sendRepeatable(
    booking.barberId,
    booking._id,
    "RESCHEDULE_REJECTED",
    "Reschedule rejected",
    `The customer rejected the new time, so the appointment of ${bookingDay(booking)} at ${booking.startTime} is cancelled and the deposit is refunded.`,
    bookingData(booking),
  );

// Tells both sides that nothing changed: the customer did not answer in time.
export const notifyRescheduleExpired = async (booking) => {
  await sendRepeatable(
    booking.customerId,
    booking._id,
    "RESCHEDULE_EXPIRED",
    "Time change expired",
    `You did not answer in time, so your appointment stays on ${bookingDay(booking)} at ${booking.startTime}.`,
    bookingData(booking),
  );
  await sendRepeatable(
    booking.barberId,
    booking._id,
    "RESCHEDULE_EXPIRED",
    "No answer to your proposal",
    `The customer did not answer, so the appointment stays on ${bookingDay(booking)} at ${booking.startTime}.`,
    bookingData(booking),
  );
};

// The customer accepted but the new time could not be applied any more.
export const notifyRescheduleFailed = async (booking, reason) => {
  await sendRepeatable(
    booking.customerId,
    booking._id,
    "RESCHEDULE_FAILED",
    "Time change not possible",
    `The new time is no longer available, so your appointment stays on ${bookingDay(booking)} at ${booking.startTime}.`,
    bookingData(booking),
  );
  await sendRepeatable(
    booking.barberId,
    booking._id,
    "RESCHEDULE_FAILED",
    "Reschedule could not be applied",
    reason,
    bookingData(booking),
  );
};

// ======================================
// BOOKING EVENT NOTIFICATIONS AND LIVE STATUS
// ======================================

// " Reason: ..." for a message, or nothing when there is no reason.
const reasonText = (reason) => {
  const text = typeof reason === "string" ? reason.trim() : "";
  return text ? ` Reason: ${text.replace(/\.+$/, "")}.` : "";
};

// The booking status a notification type stands for, sent live to the app as
// "booking:status-changed" so lists and toasts refresh without polling.
// Reschedule outcomes that return to CONFIRMED are left out on purpose: the
// barber app shows a "paid" toast for CONFIRMED, and those already arrive as
// new_notification.
const STATUS_BY_TYPE = {
  BOOKING_REQUEST: "PENDING_BARBER",
  OFF_PEAK_REQUEST: "PENDING_BARBER_APPROVAL",
  BOOKING_ACCEPTED: "PENDING_CUSTOMER",
  BOOKING_CONFIRMED: "CONFIRMED",
  BOOKING_REJECTED: "REJECTED",
  OFF_PEAK_REJECTED: "REJECTED",
  BOOKING_TIMEOUT: "EXPIRED",
  BOOKING_EXPIRED: "EXPIRED",
  OFF_PEAK_CANCELLED: "CANCELLED",
  BOOKING_CANCELLED: "CANCELLED",
  RESCHEDULE_REQUESTED: "PENDING_CUSTOMER_RESCHEDULE",
  RESCHEDULE_REJECTED: "CANCELLED",
  BOOKING_NO_SHOW: "NO_SHOW",
  BOOKING_COMPLETED: "COMPLETED",
  BOOKING_CANCELLED_BY_SALON: "CANCELLED",
  BOOKING_AUTO_CANCELLED: "CANCELLED",
};

const emitStatus = (userId, bookingId, status, type = null) => {
  try {
    getIO()
      .to(`user:${userId}`)
      .emit("booking:status-changed", {
        bookingId: String(bookingId),
        status,
        ...(type && { type }),
      });
  } catch (error) {
    console.error("Booking status event error:", error.message);
  }
};

const emitStatusChange = (userId, bookingId, type) => {
  const status = STATUS_BY_TYPE[type];
  if (status) emitStatus(userId, bookingId, status, type);
};

// For transitions that send no notification (a service starting).
export const emitBookingStatusChanged = (booking, status) => {
  for (const userId of getRecipients(booking)) {
    emitStatus(userId, booking._id, status);
  }
};

// The barber accepted: the customer has a few minutes to pay the deposit.
export const notifyBookingAccepted = (booking) =>
  sendNow(
    booking.customerId,
    booking._id,
    "BOOKING_ACCEPTED",
    "Booking accepted",
    `Your request for ${bookingDay(booking)} at ${booking.startTime} was accepted. Please pay the deposit of PKR ${booking.depositAmount} within ${PAYMENT_HOLD_MINUTES} minutes.`,
    {
      ...bookingData(booking),
      depositAmount: booking.depositAmount,
      expiresAt: booking.holdExpiresAt,
    },
  );

// The customer cancelled. Pass the reason without the LATE_CANCEL prefix.
export const notifyBookingCancelled = (booking, { reason, isLateCancel }) =>
  sendNow(
    booking.barberId,
    booking._id,
    "BOOKING_CANCELLED",
    "Booking cancelled",
    `The customer cancelled the appointment of ${bookingDay(booking)} at ${booking.startTime}.${reasonText(reason)} The slot is free again.`,
    { ...bookingData(booking), reason, isLateCancel: Boolean(isLateCancel) },
  );

export const notifyBookingNoShow = (booking) =>
  sendNow(
    booking.customerId,
    booking._id,
    "BOOKING_NO_SHOW",
    "Missed appointment",
    `You did not show up for your appointment on ${bookingDay(booking)} at ${booking.startTime}, so the deposit of PKR ${booking.depositAmount} is not refunded.`,
    { ...bookingData(booking), depositForfeited: true },
  );

export const notifyBookingCompleted = (
  booking,
  { pointsAwarded, remainingPaid, remainingAmount },
) =>
  sendNow(
    booking.customerId,
    booking._id,
    "BOOKING_COMPLETED",
    "Visit completed",
    remainingPaid
      ? isLoyaltyAutomationEnabled()
        // The points arrive in their own message (LOYALTY_EARNED).
        ? "Thank you for visiting. Your visit is completed."
        : `Thank you for visiting. You earned ${pointsAwarded} loyalty points.`
      : `Your visit is completed. PKR ${remainingAmount} is still unpaid, so no loyalty points were added.`,
    { ...bookingData(booking), pointsAwarded, remainingPaid, remainingAmount },
  );

// M7: the points confirmation that n8n asks the backend to send. The push
// and the lock screen never show the point value.
export const notifyLoyaltyEarned = ({ customerId, bookingId, pointsAwarded }) =>
  sendNow(
    customerId,
    bookingId,
    "LOYALTY_EARNED",
    "Loyalty points added",
    "Your visit earned loyalty points. Open Trimly to see your balance.",
    {
      bookingId: String(bookingId),
      pointsAwarded,
      recipientRole: "CUSTOMER",
    },
  );

// M7 (P4-43): asks the customer to review a completed visit. Generic text:
// no salon, barber, code or review text on the lock screen.
export const notifyReviewRequested = ({ customerId, bookingId, branchId }) =>
  sendNow(
    customerId,
    bookingId,
    "REVIEW_REQUESTED",
    "How was your visit?",
    "Your visit is done. Open Trimly to rate it.",
    {
      bookingId: String(bookingId),
      branchId: branchId ? String(branchId) : undefined,
      recipientRole: "CUSTOMER",
    },
  );

// M7 (P4-42): the owner's review trend alert. Generic text: no review text,
// no names. bookingId holds the alert id (one message per alert).
export const notifySentimentAlert = ({ ownerId, alertId, branchId, rule }) =>
  sendNow(
    ownerId,
    alertId,
    "REVIEW_NEGATIVE",
    "Review trend alert",
    "Your salon's review trend needs attention.",
    {
      alertId: String(alertId),
      branchId: String(branchId),
      rule,
      recipientRole: "SALON_OWNER",
    },
  );

// ======================================
// PHASE 11: SUBSTITUTE BARBER AND SALON CANCELLATION
// ======================================

const karachiClock = (date) =>
  new Date(date.getTime() + 5 * 60 * 60 * 1000).toISOString().slice(11, 16);

// To the customer: the salon gave the booking to another barber. They may
// cancel for a full refund until 1 hour before the appointment.
export const notifyBookingSubstituted = (booking, { barberName, reason }) =>
  sendRepeatable(
    booking.customerId,
    booking._id,
    "BOOKING_SUBSTITUTED",
    "Your barber was changed",
    `The salon changed your barber for ${bookingDay(booking)} at ${booking.startTime} to ${barberName}.${reasonText(reason)} Your appointment stays confirmed. If you prefer not to keep it, you can cancel up to 1 hour before the appointment and get your deposit back.`,
    { ...bookingData(booking), barberName, reason: reason ?? null },
  );

// To the new barber.
export const notifyBookingAssigned = (booking, { customerName, reason }) =>
  sendRepeatable(
    booking.barberId,
    booking._id,
    "BOOKING_ASSIGNED",
    "Booking assigned to you",
    `The salon assigned you a booking for ${bookingDay(booking)} at ${booking.startTime}${customerName ? ` (${customerName})` : ""}.${reasonText(reason)}`,
    { ...bookingData(booking), reason: reason ?? null },
  );

// To the barber who had the booking before.
export const notifyBookingReassigned = (booking, previousBarberId, { reason }) =>
  sendRepeatable(
    previousBarberId,
    booking._id,
    "BOOKING_REASSIGNED",
    "Booking moved to another barber",
    `The salon moved your booking of ${bookingDay(booking)} at ${booking.startTime} to another barber.${reasonText(reason)}`,
    { ...bookingData(booking), reason: reason ?? null },
  );

// To the customer (full refund) and the barber the booking was with.
export const notifyBookingCancelledBySalon = async (booking, { reason }) => {
  await sendNow(
    booking.customerId,
    booking._id,
    "BOOKING_CANCELLED_BY_SALON",
    "Booking cancelled by the salon",
    `The salon had to cancel your appointment of ${bookingDay(booking)} at ${booking.startTime}.${reasonText(reason)} Your deposit of PKR ${booking.depositAmount} will be refunded in full.`,
    {
      ...bookingData(booking),
      reason: reason ?? null,
      refundedAmount: booking.depositAmount,
    },
  );
  await sendNow(
    booking.barberId,
    booking._id,
    "BOOKING_CANCELLED_BY_SALON",
    "Booking cancelled by the salon",
    `The salon cancelled the appointment of ${bookingDay(booking)} at ${booking.startTime}.${reasonText(reason)}`,
    { ...bookingData(booking), reason: reason ?? null },
  );
};

// To the owner: a booking still has no substitute and will be cancelled.
export const notifySubstituteNeeded = (ownerId, booking, autoCancelAt) =>
  sendNow(
    ownerId,
    booking._id,
    "SUBSTITUTE_NEEDED",
    "Booking needs a substitute barber",
    `The booking of ${bookingDay(booking)} at ${booking.startTime} has no available barber. Assign a substitute, or it is cancelled and refunded automatically at ${karachiClock(autoCancelAt)}.`,
    {
      ...bookingData(booking),
      barberId: String(booking.barberId),
      branchId: String(booking.branchId),
      autoCancelAt,
    },
  );

// To the owner: the booking was cancelled by the system.
export const notifyBookingAutoCancelled = (ownerId, booking) =>
  sendNow(
    ownerId,
    booking._id,
    "BOOKING_AUTO_CANCELLED",
    "Booking cancelled automatically",
    `The booking of ${bookingDay(booking)} at ${booking.startTime} had no available barber 2 hours before the start, so it was cancelled and the customer's deposit is refunded.`,
    bookingData(booking),
  );

// ======================================
// OWNER NOTIFICATIONS
// ======================================

// Sends to the owner of the booking's salon. The text has no customer name,
// price or appointment code, and the push only says to open the app.
const toOwner = async (booking, type, title, message, extra = {}) => {
  try {
    const branchId = String(booking.branchId?._id ?? booking.branchId);
    const ownerId = (await branchRepository.findBranchById(branchId))?.ownerId;
    if (!ownerId) return;
    await sendNow(ownerId, booking._id, type, title, message, {
      ...bookingData(booking),
      branchId,
      barberId: String(booking.barberId?._id ?? booking.barberId),
      ...extra,
    });
  } catch (error) {
    console.error(`${type} owner notification error:`, error.message);
  }
};

// A customer cancelled a paid booking of the salon.
export const notifyOwnerBookingCancelled = (booking, { isLateCancel }) =>
  toOwner(
    booking,
    "OWNER_BOOKING_CANCELLED",
    "Booking cancelled by the customer",
    `A customer cancelled the booking of ${bookingDay(booking)} at ${booking.startTime}.${isLateCancel ? " It was a late cancellation, so the deposit is kept." : ""}`,
    { isLateCancel: Boolean(isLateCancel) },
  );

// A customer did not come to a booking of the salon.
export const notifyOwnerNoShow = (booking) =>
  toOwner(
    booking,
    "OWNER_BOOKING_NO_SHOW",
    "Customer did not show up",
    `A customer did not come to the booking of ${bookingDay(booking)} at ${booking.startTime}.`,
  );

// A paid off-peak booking was refused by the barber or got no answer in time;
// the customer's deposit is refunded.
export const notifyOwnerOffPeakDeclined = (booking, { byTimeout }) =>
  toOwner(
    booking,
    "OWNER_OFF_PEAK_DECLINED",
    byTimeout ? "Booking cancelled: no answer from the barber" : "Barber declined a booking",
    byTimeout
      ? `The barber did not answer the booking of ${bookingDay(booking)} at ${booking.startTime} in time, so it was cancelled and the deposit is refunded.`
      : `The barber declined the booking of ${bookingDay(booking)} at ${booking.startTime}. The deposit is refunded.`,
    { byTimeout: Boolean(byTimeout) },
  );
