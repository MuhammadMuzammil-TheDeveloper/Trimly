import Refund from "../model/refundModel.js";

export const createRefund = async (data) => {
  return await Refund.create(data);
};


export const findRefundsByBookingId = async (bookingId) => {
  return await Refund.find({ bookingId, deletedAt: null })
    .populate("statusId", "name type")
    .sort({ createdAt: -1 })
    .lean();
};
