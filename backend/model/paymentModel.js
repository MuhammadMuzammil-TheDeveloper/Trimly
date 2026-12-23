import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: [true, "Booking reference is required"],
    },
    statusId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Status",
      required: [true, "Status reference is required"],
    },
    paymentGateway: {
      type: String,
      required: [true, "Payment gateway is required"],
      enum: ["JAZZCASH", "EASYPAISA", "CASH"],
      uppercase: true,
    },
    transactionId: {
      type: String,
      required: [true, "Transaction ID is required"],
      unique: true,
      trim: true,
    },
    // DEPOSIT is the 30% paid in the app. REMAINING is the rest, paid in cash
    // at the salon and confirmed by the barber when the service is completed.
    kind: {
      type: String,
      enum: ["DEPOSIT", "REMAINING"],
      default: "DEPOSIT",
    },
    amount: {
      type: Number,
      required: [true, "Amount is required"],
      min: [0, "Amount cannot be negative"],
    },
    rawGatewayResponse: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    // Set when the customer cancelled after paying, so the salon keeps it.
    forfeitedAt: {
      type: Date,
      default: null,
    },
    forfeitReason: {
      type: String,
      default: null,
      trim: true,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

paymentSchema.index({ bookingId: 1 });

const Payment = mongoose.model("Payment", paymentSchema);

export default Payment;