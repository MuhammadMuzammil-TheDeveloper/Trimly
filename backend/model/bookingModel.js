import mongoose from "mongoose";

const bookingSchema = new mongoose.Schema(
  {
    appointmentCode: {
      type: String,
      default: null,
      uppercase: true,
      trim: true,
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Customer reference is required"],
    },
    barberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Barber reference is required"],
    },
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      required: [true, "Branch reference is required"],
    },
    statusId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Status",
      required: [true, "Status reference is required"],
    },
    bookingDate: {
      type: Date,
      required: [true, "Booking date is required"],
    },
    startTime: {
      type: String,
      required: [true, "Start time is required"],
      match: [
        /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/,
        "Please enter a valid time format (HH:MM)",
      ],
    },
    endTime: {
      type: String,
      required: [true, "End time is required"],
      match: [
        /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/,
        "Please enter a valid time format (HH:MM)",
      ],
    },
    actualStartTime: {
      type: Date,
      default: null,
    },
    actualEndTime: {
      type: Date,
      default: null,
    },
    customerPresent: {
      type: Boolean,
      default: false,
    },
    // Set when the barber completes the service: did the customer pay the
    // rest (total minus deposit) at the salon? null until then.
    remainingPaid: { type: Boolean, default: null },
    remainingAmount: { type: Number, default: null },
    // A barber's reschedule proposal, kept until the customer answers.
    rescheduleProposedDate: { type: Date, default: null },
    // Why the barber asked to move the appointment (shown to the customer).
    rescheduleReason: { type: String, default: null },
    rescheduleProposedStartTime: { type: String, default: null },
    rescheduleProposedEndTime: { type: String, default: null },
    holdExpiresAt: {
      type: Date,
      default: null,
    },
    services: [
      {
        serviceId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Service",
        },
        name: String,
        // The price the customer pays for this service (after a service discount).
        price: Number,
        // Phase 14: the list price and the discount that was applied.
        originalPrice: Number,
        discountPercentage: Number,
        durationMinutes: Number,
      },
    ],
    totalAmount: {
      type: Number,
      required: [true, "Total amount is required"],
      min: [0, "Total amount cannot be negative"],
    },
    depositAmount: {
      type: Number,
      required: [true, "Deposit amount is required"],
      min: [0, "Deposit amount cannot be negative"],
    },
    bufferMinutes: {
      type: Number,
      default: 15,
    },
    isOffPeakBooking: {
      type: Boolean,
      default: false,
    },
    // True when the service runs past the barber's closing time for that day.
    // Shown to the barber so they can reject the request if they prefer.
    exceedsWorkingHours: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    cancelReason: {
      type: String,
      default: null,
      trim: true,
    },
    // Service discount (phase 14): list price of all services, the discount
    // taken off, and subtotalAmount = the price after it (before loyalty points).
    originalSubtotalAmount: { type: Number, default: null },
    serviceDiscountAmount: { type: Number, default: 0 },
    // Loyalty redemption (phase 13). totalAmount is the price after the
    // discount; subtotalAmount is the price before it. The points are taken
    // from the customer when the deposit is paid.
    subtotalAmount: { type: Number, default: null },
    loyaltyDiscountAmount: { type: Number, default: 0 },
    loyaltyPointsRedeemed: { type: Number, default: 0 },
    loyaltyQuoteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LoyaltyQuote",
      default: null,
    },
    // Set when the salon owner moved the booking to another barber. The
    // customer may then cancel for a full refund until 1 hour before the start.
    substitutedFromBarberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    substitutedAt: { type: Date, default: null },
    substituteReason: { type: String, default: null, trim: true },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

bookingSchema.index({ customerId: 1 });
bookingSchema.index({
  barberId: 1,
  bookingDate: 1,
  startTime: 1,
  endTime: 1,
});
bookingSchema.index({ branchId: 1 });
bookingSchema.index({ holdExpiresAt: 1 });

// FIX: Race condition prevention — unique active booking per barber/date/startTime
bookingSchema.index(
  { barberId: 1, bookingDate: 1, startTime: 1 },
  {
    unique: true,
    partialFilterExpression: { isActive: true },
    name: "unique_active_booking_slot",
  },
);
bookingSchema.index(
  { appointmentCode: 1 },
  {
    unique: true,
    partialFilterExpression: {
      appointmentCode: { $type: "string" },
    },
    name: "unique_appointment_code",
  }
);
const Booking = mongoose.model("Booking", bookingSchema);

export default Booking;