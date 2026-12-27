import mongoose from "mongoose";

// One row per owner alert about the review trend of a salon (P4-42).
const sentimentAlertSchema = new mongoose.Schema(
  {
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    rule: { type: String, enum: ["THREE_NEGATIVE", "DECLINE"], required: true },
    // Identifies the reviews that caused it, so the same set never alerts twice.
    signature: { type: String, required: true },
    // Counts and averages for the owner screen. Never review text.
    stats: { type: mongoose.Schema.Types.Mixed, default: {} },
    notificationId: { type: mongoose.Schema.Types.ObjectId, default: null },
    emailStatus: { type: String, enum: ["PENDING", "SENT", "FAILED", "SKIPPED"], default: "PENDING" },
    emailAttempts: { type: Number, default: 0 },
  },
  { timestamps: true },
);

sentimentAlertSchema.index({ branchId: 1, createdAt: -1 });
sentimentAlertSchema.index({ emailStatus: 1, emailAttempts: 1 });

export default mongoose.model("SentimentAlert", sentimentAlertSchema);
