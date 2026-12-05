import mongoose from "mongoose";

const whatsappReminderSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
    },
    reminderType: {
      type: String,
      enum: ["24H", "1H"],
      required: true,
    },
    scheduledAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: ["PENDING", "PROCESSING", "SENT", "FAILED", "CANCELLED"],
      default: "PENDING",
    },
    attempts: {
      type: Number,
      default: 0,
    },
    nextAttemptAt: {
      type: Date,
      default: Date.now,
    },
    lastAttemptAt: {
      type: Date,
      default: null,
    },
    sentAt: {
      type: Date,
      default: null,
    },
    messageId: {
      type: String,
      default: null,
    },
    deliveryStatus: {
      type: String,
      default: null,
    },
    deliveryError: {
      type: String,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
  },
  { timestamps: true },
);

whatsappReminderSchema.index(
  { bookingId: 1, reminderType: 1 },
  { unique: true },
);

whatsappReminderSchema.index({ status: 1, scheduledAt: 1 });

whatsappReminderSchema.index(
  { messageId: 1 },
  { unique: true, sparse: true },
);

const WhatsAppReminder = mongoose.model(
  "WhatsAppReminder",
  whatsappReminderSchema,
);

export default WhatsAppReminder;