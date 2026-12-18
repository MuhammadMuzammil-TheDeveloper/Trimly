import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      default: null,
    },

    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
    ],

    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      default: null,
    },

    // "BOOKING" = customer-barber chat, "SALON" = customer-salon thread.
    type: {
      type: String,
      enum: ["BOOKING", "SALON"],
      default: "BOOKING",
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    blockedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
    lastSequence: { type: Number, default: 0 },
    customerReadSequence: { type: Number, default: 0 },
    salonReadSequence: { type: Number, default: 0 },

    lastMessage: {
      type: String,
      default: "",
      trim: true,
    },

    lastMessageAt: {
      type: Date,
      default: Date.now,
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

conversationSchema.index({ participants: 1 });
conversationSchema.index({ lastMessageAt: -1 });

conversationSchema.index(
  { bookingId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      bookingId: { $type: "objectId" },
    },
    name: "unique_booking_conversation",
  },
);

// One salon thread per customer and salon.
conversationSchema.index(
  { customerId: 1, branchId: 1 },
  {
    unique: true,
    partialFilterExpression: { type: "SALON" },
    name: "unique_salon_conversation",
  },
);

const Conversation = mongoose.model(
  "Conversation",
  conversationSchema,
);

export default Conversation;