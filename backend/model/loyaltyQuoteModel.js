import mongoose from "mongoose";

// A priced offer to spend points on one booking. It is bound to the customer
// and to the exact selection, lives for a few minutes and can be used once.
const loyaltyQuoteSchema = new mongoose.Schema(
  {
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    // Barber, services with their prices, date and start time, as one string.
    selection: { type: String, required: true },
    points: { type: Number, required: true },
    subtotal: { type: Number, required: true },
    discountAmount: { type: Number, required: true },
    totalAmount: { type: Number, required: true },
    depositAmount: { type: Number, required: true },
    policyVersion: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    consumedAt: { type: Date, default: null },
    bookingId: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", default: null },
  },
  { timestamps: true },
);

// Old quotes are removed a day after they expire.
loyaltyQuoteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export default mongoose.model("LoyaltyQuote", loyaltyQuoteSchema);
