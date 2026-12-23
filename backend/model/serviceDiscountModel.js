import mongoose from "mongoose";

// A discount on services of one salon for one Karachi date and time window.
// The start is included and the end is not. A whole-day discount is
// 00:00 to 24:00. Not permanent: it has a date.
const serviceDiscountSchema = new mongoose.Schema(
  {
    branchId: { type: mongoose.Schema.Types.ObjectId, ref: "Branch", required: true },
    appliesToAll: { type: Boolean, default: false },
    serviceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Service", _id: false }],
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    startTime: { type: String, default: "00:00" },
    endTime: { type: String, default: "24:00" },
    percent: { type: Number, required: true, min: 1, max: 70 },
    source: { type: String, enum: ["MANUAL", "SUGGESTION"], required: true },
    suggestionId: { type: mongoose.Schema.Types.ObjectId, ref: "DiscountSuggestion", default: null },
    status: { type: String, enum: ["ACTIVE", "CANCELLED"], default: "ACTIVE" },
    cancelledAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true },
);

serviceDiscountSchema.index({ branchId: 1, date: 1, status: 1 });

export default mongoose.model("ServiceDiscount", serviceDiscountSchema);
