
import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },

    type: {
      type: String,
      enum: [
        "BOOKING_CONFIRMED",
        "APPOINTMENT_REMINDER_1H",
        "OFF_PEAK_REQUEST",
        "OFF_PEAK_REJECTED",
        "OFF_PEAK_CANCELLED",
        // "Barber is back" reminder. bookingId holds the barber break id.
        "BREAK_OVER",
        "BOOKING_REQUEST",
        "BOOKING_REJECTED",
        "BOOKING_TIMEOUT",
        // Sent to the barber when the customer does not pay the deposit in time.
        "BOOKING_EXPIRED",
        // For the two below bookingId holds the queue entry id.
        "QUEUE_SLOT_TAKEN",
        "QUEUE_EXPIRED",
        "QUEUE_PROMOTED",
        "RESCHEDULE_REQUESTED",
        "RESCHEDULE_ACCEPTED",
        "RESCHEDULE_REJECTED",
        "RESCHEDULE_EXPIRED",
        "RESCHEDULE_FAILED",
        // Sent to the customer when the barber accepts: pay the deposit in time.
        "BOOKING_ACCEPTED",
        // Sent to the barber when the customer cancels.
        "BOOKING_CANCELLED",
        // Sent to the customer when the barber marks a no-show.
        "BOOKING_NO_SHOW",
        // Sent to the customer when the service is completed.
        "BOOKING_COMPLETED",
        // Phase 11: the salon owner changed the barber of a booking.
        "BOOKING_SUBSTITUTED",
        "BOOKING_ASSIGNED",
        "BOOKING_REASSIGNED",
        // The salon (owner, or the system for lack of a substitute) cancelled
        // a paid booking; the whole deposit is refunded.
        "BOOKING_CANCELLED_BY_SALON",
        "BOOKING_AUTO_CANCELLED",
        // Reminder to the owner: bookings still need a substitute barber.
        "SUBSTITUTE_NEEDED",
        // To the salon owner: things that happened to a booking of the salon.
        "OWNER_BOOKING_CANCELLED",
        "OWNER_BOOKING_NO_SHOW",
        "OWNER_OFF_PEAK_DECLINED",
        // M7 automation: the points of a completed visit, sent through n8n.
        "LOYALTY_EARNED",
        // M7 automation: ask the customer to review a completed visit.
        "REVIEW_REQUESTED",
        // M7 (P4-42): to the salon owner when the review trend turns bad.
        // bookingId holds the alert id.
        "REVIEW_NEGATIVE",
      ],
      required: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    message: {
      type: String,
      required: true,
      trim: true,
    },

    data: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },

    scheduledAt: {
      type: Date,
      default: null,
    },

    status: {
      type: String,
      enum: ["SCHEDULED", "PROCESSING", "SENT", "CANCELLED"],
      default: "SENT",
    },

    isRead: {
      type: Boolean,
      default: false,
    },

    readAt: {
      type: Date,
      default: null,
    },

    sentAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// One notification of each type per user per booking.
notificationSchema.index(
  { userId: 1, bookingId: 1, type: 1 },
  { unique: true }
);

// Efficient notification history.
notificationSchema.index({
  userId: 1,
  createdAt: -1,
});

// Efficient unread count.
notificationSchema.index({
  userId: 1,
  isRead: 1,
});

// Cron only queries due notifications.
notificationSchema.index({
  status: 1,
  scheduledAt: 1,
});

const Notification = mongoose.model(
  "Notification",
  notificationSchema
);

export default Notification;
