import ServiceDiscount from "../model/serviceDiscountModel.js";

export const createDiscount = async (data) =>
  (await ServiceDiscount.create(data)).toObject();

export const deleteDiscount = async (discountId) =>
  ServiceDiscount.deleteOne({ _id: discountId });

// Discounts that can still price a booking on this date (not cancelled).
export const findActiveByBranchDate = async (branchId, date) =>
  ServiceDiscount.find({ branchId, date, status: "ACTIVE" }).lean();

export const findByBranch = async (branchId) =>
  ServiceDiscount.find({ branchId }).sort({ date: -1, startTime: -1, createdAt: -1 }).lean();

export const findByIdAndBranch = async (discountId, branchId) =>
  ServiceDiscount.findOne({ _id: discountId, branchId }).lean();

// Only an ACTIVE discount can be cancelled, and only once.
export const cancelActiveDiscount = async (discountId, branchId) =>
  ServiceDiscount.findOneAndUpdate(
    { _id: discountId, branchId, status: "ACTIVE" },
    { $set: { status: "CANCELLED", cancelledAt: new Date() } },
    { returnDocument: "after" },
  ).lean();
