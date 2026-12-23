import Payment from "../model/paymentModel.js";

export const createPayment = async (data) => {
  return await Payment.create(data);
};

// The deposit payment (the cash paid at the salon is a separate record).
export const findPaymentByBookingId = async (bookingId) => {
  return await Payment.findOne({
    bookingId,
    kind: { $ne: "REMAINING" },
    deletedAt: null,
  }).lean();
};

export const findRemainingPaymentByBookingId = async (bookingId) => {
  return await Payment.findOne({
    bookingId,
    kind: "REMAINING",
    deletedAt: null,
  }).lean();
};


// A forfeited deposit stays a SUCCESS payment; these two fields say it was
// kept by the salon because the customer cancelled.
export const markPaymentForfeited = async (paymentId, reason) => {
  return await Payment.findByIdAndUpdate(
    paymentId,
    { $set: { forfeitedAt: new Date(), forfeitReason: reason } },
    { returnDocument: "after" },
  ).lean();
};
