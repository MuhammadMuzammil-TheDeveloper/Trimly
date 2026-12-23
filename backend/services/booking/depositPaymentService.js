import { randomUUID } from "node:crypto";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as paymentRepository from "../../repository/paymentRepository.js";

// Deposits paid through the timer flow have no payment record yet (the mock
// payment is saved only for off-peak bookings), but a refund or a forfeit
// needs one. This returns the existing record or writes the missing mock one.
// It goes away when the payment step saves the record at pay time.
export const ensureDepositPayment = async (booking) => {
  const existing = await paymentRepository.findPaymentByBookingId(booking._id);
  if (existing) return existing;

  const paid = await bookingRepository.findBookingStatus("SUCCESS", "PAYMENT");
  if (!paid) throw new Error("STATUS_NOT_FOUND_SUCCESS");

  return paymentRepository.createPayment({
    bookingId: booking._id,
    statusId: paid._id,
    paymentGateway: "JAZZCASH",
    transactionId: `MOCK-${randomUUID()}`,
    amount: booking.depositAmount,
    rawGatewayResponse: { mock: true, recordedAtRefund: true },
  });
};

// The rest of the price, paid in cash at the salon. The barber confirms it
// when completing the service. One record per booking, however often it is
// asked for.
export const ensureRemainingPayment = async (booking, amount) => {
  const existing = await paymentRepository.findRemainingPaymentByBookingId(
    booking._id,
  );
  if (existing) return existing;

  const paid = await bookingRepository.findBookingStatus("SUCCESS", "PAYMENT");
  if (!paid) throw new Error("STATUS_NOT_FOUND_SUCCESS");

  return paymentRepository.createPayment({
    bookingId: booking._id,
    statusId: paid._id,
    paymentGateway: "CASH",
    kind: "REMAINING",
    transactionId: `CASH-${randomUUID()}`,
    amount,
    rawGatewayResponse: { confirmedByBarber: true },
  });
};
