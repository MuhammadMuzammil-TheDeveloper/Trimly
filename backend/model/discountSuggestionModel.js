import mongoose from "mongoose";
import { SUGGESTION_STATUS } from "../config/discountSuggestion.js";

const discountSuggestionSchema = new mongoose.Schema(
  {
    branchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Branch",
      required: true,
    },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    occupancyPercent: { type: Number, required: true, min: 0, max: 100 },
    bookedMinutes: { type: Number, required: true, min: 0 },
    capacityMinutes: { type: Number, required: true, min: 0 },
    suggestedDiscountPercent: { type: Number, required: true, min: 1, max: 70 },
    status: {
      type: String,
      enum: Object.values(SUGGESTION_STATUS),
      default: SUGGESTION_STATUS.PENDING,
    },
    decidedAt: { type: Date, default: null },
    // Filled when accepted: the discount that was created and its time window.
    discountId: { type: mongoose.Schema.Types.ObjectId, ref: "ServiceDiscount", default: null },
    startTime: { type: String, default: null },
    endTime: { type: String, default: null },
    // Filled when the owner accepts: what was changed (so it can be reverted by hand).
    appliedServices: [
      {
        serviceId: { type: mongoose.Schema.Types.ObjectId, ref: "Service" },
        previousDiscountPercent: Number,
        discountPercent: Number,
        _id: false,
      },
    ],
  },
  { timestamps: true },
);

discountSuggestionSchema.index({ branchId: 1, date: 1 }, { unique: true });

export default mongoose.model("DiscountSuggestion", discountSuggestionSchema);
