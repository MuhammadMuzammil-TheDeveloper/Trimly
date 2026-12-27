import mongoose from "mongoose";

// One row per automation event (M7). It is written by the backend before n8n
// hears about it, so a crash or an n8n outage cannot lose the work.
const automationEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true, unique: true },
    version: { type: Number, required: true, default: 1 },
    type: {
      type: String,
      enum: ["LOYALTY_CREDITED", "VISIT_COMPLETED", "SENTIMENT_ALERT_DUE"],
      required: true,
    },
    // bookingId for visit and loyalty events, alertId for sentiment.
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
    alertId: { type: String, default: null },
    occurredAt: { type: Date, required: true },
    delayMinutes: { type: Number, default: 0 },
    // occurredAt + delayMinutes. Null on events written before it existed.
    dueAt: { type: Date, default: null },

    // Backend -> n8n
    deliveryStatus: {
      type: String,
      enum: ["PENDING", "ACKED", "FAILED"],
      default: "PENDING",
    },
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: Date.now },
    lastError: { type: String, default: null },
    ackedAt: { type: Date, default: null },

    // n8n -> backend (the final answer of the callback)
    processedStatus: { type: String, enum: ["SENT", "SKIPPED", null], default: null },
    skipReason: { type: String, default: null },
    notificationId: { type: mongoose.Schema.Types.ObjectId, default: null },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

automationEventSchema.index({ deliveryStatus: 1, nextAttemptAt: 1 });
automationEventSchema.index({ deliveryStatus: 1, processedStatus: 1, ackedAt: 1 });

export default mongoose.model("AutomationEvent", automationEventSchema);
