import Payment from "../model/paymentModel.js";

export const createPayment = async (data) => {
  return await Payment.create(data);
};

export const findPaymentByBookingId = async (bookingId) => {
  return await Payment.findOne({ bookingId, deletedAt: null }).lean();
};
