import mongoose from "mongoose";

const servicePriceHistorySchema = new mongoose.Schema(
  {
    serviceId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Service",
      required: true,
    },
    oldPrice: {
      type: Number,
      default: 0, // 0 means new service creation
    },
    newPrice: {
      type: Number,
      required: true,
    },
    changedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true }
);

servicePriceHistorySchema.index({ serviceId: 1, createdAt: -1 });

const ServicePriceHistory = mongoose.model("ServicePriceHistory", servicePriceHistorySchema);
export default ServicePriceHistory;