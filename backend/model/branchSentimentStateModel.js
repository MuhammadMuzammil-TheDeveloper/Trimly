import mongoose from "mongoose";

// The cooldown of one salon. Reserved atomically before an alert is sent, so
// two checks at the same time cannot send two alerts.
const branchSentimentStateSchema = new mongoose.Schema({
  branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true, unique: true },
  cooldownUntil: { type: Date, default: () => new Date(0) },
  lastSignature: { type: String, default: null },
});

export default mongoose.model("BranchSentimentState", branchSentimentStateSchema);
