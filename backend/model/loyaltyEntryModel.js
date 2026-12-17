import mongoose from "mongoose";

// Loyalty ledger. The balance is always the sum of these rows.
const loyaltyEntrySchema = new mongoose.Schema(
  {
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      default: null,
    },
    type: {
      type: String,
      enum: ["EARN", "REDEEM", "EXPIRE", "ADJUST"],
      required: true,
    },
    points: { type: Number, required: true }, // signed
    reason: { type: String, default: "" },
    // Duplicate protection, e.g. "earn:<bookingId>".
    key: { type: String, required: true, unique: true },
    // 1, 2, 3... for EARN rows, so two visits cannot claim the same number.
    visitNumber: { type: Number },
  },
  { timestamps: true },
);

loyaltyEntrySchema.index({ customerId: 1, createdAt: -1 });
loyaltyEntrySchema.index(
  { customerId: 1, visitNumber: 1 },
  { unique: true, partialFilterExpression: { visitNumber: { $exists: true } } },
);

export default mongoose.model("LoyaltyEntry", loyaltyEntrySchema);
