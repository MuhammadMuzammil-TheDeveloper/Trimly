// services/booking/bookingActionService.js
import { PAYMENT_HOLD_MINUTES } from "../../config/bookingRules.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import {
  notifyBookingConfirmed,
  notifyBookingRejected,
  notifyBookingAccepted,
} from "../notification/notificationService.js";
import { advanceQueue, closeQueueForBooking } from "./queuePromotionService.js";
import { barberRespondToOffPeak } from "./offPeakBookingService.js";
import { randomBytes } from "node:crypto";
import * as paymentRepository from "../../repository/paymentRepository.js";
import { withLock } from "../../utils/keyedLock.js";
import { chargeDeposit } from "./paymentGatewayService.js";
import { ensureDepositPayment } from "./depositPaymentService.js";
import {
  redeemPointsForBooking,
  restorePointsQuietly,
} from "../customer/loyaltyService.js";

const generateAppointmentCode = () => {
  return `TRM-${randomBytes(4).toString("hex").toUpperCase()}`;
};
const getStatus = async (name, type = "BOOKING") => {
  const status = await Status.findOne({ name, type, deletedAt: null });
  if (!status) throw new Error(`STATUS_NOT_FOUND_${name}`);
  return status;
};

// ==========================================
// ACCEPT BOOKING
// ==========================================
export const acceptBooking = async (barberUserId, bookingId) => {
  const booking = await Booking.findOne({
    _id: bookingId,
    barberId: barberUserId,
    deletedAt: null,
  });
  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  // Off-peak requests are answered with the same button in the app.
  if (booking.isOffPeakBooking) {
    return barberRespondToOffPeak(barberUserId, bookingId, "ACCEPT");
  }

  const pendingStatus = await getStatus("PENDING_BARBER");
  if (String(booking.statusId) !== String(pendingStatus._id)) {
    throw new Error("INVALID_STATE");
  }

  if (!booking.holdExpiresAt || new Date(booking.holdExpiresAt) <= new Date()) {
    const expiredStatus = await getStatus("EXPIRED");

    await Booking.findOneAndUpdate(
      {
        _id: bookingId,
        barberId: barberUserId,
        statusId: pendingStatus._id,
        deletedAt: null,
      },
      {
        $set: {
          statusId: expiredStatus._id,
          isActive: false,
          holdExpiresAt: null,
        },
      },
      { new: true }
    );
    await advanceQueue(booking.barberId);

    throw new Error("TIMER_EXPIRED");
  }

  const pendingCustomerStatus = await getStatus("PENDING_CUSTOMER");
  const newHoldExpiresAt = new Date(Date.now() + PAYMENT_HOLD_MINUTES * 60 * 1000);

  const updatedBooking = await Booking.findOneAndUpdate(
    {
      _id: bookingId,
      barberId: barberUserId,
      statusId: pendingStatus._id,
      deletedAt: null,
      holdExpiresAt: { $gt: new Date() },
    },
    {
      $set: {
        statusId: pendingCustomerStatus._id,
        holdExpiresAt: newHoldExpiresAt,
      },
    },
    {
      new: true,
      runValidators: true,
    }
  );

  if (!updatedBooking) {
    throw new Error("INVALID_STATE");
  }

  await notifyBookingAccepted(updatedBooking);

  return {
    bookingId: updatedBooking._id,
    status: "PENDING_CUSTOMER",
    holdExpiresAt: newHoldExpiresAt,
    message: `Booking accepted. Customer has ${PAYMENT_HOLD_MINUTES} minutes to pay the deposit.`,
  };
};

// ==========================================
// REJECT BOOKING
// ==========================================
export const rejectBooking = async (barberUserId, bookingId, reason) => {
  const booking = await Booking.findOne({
    _id: bookingId,
    barberId: barberUserId,
    deletedAt: null,
  });
  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  if (booking.isOffPeakBooking) {
    return barberRespondToOffPeak(barberUserId, bookingId, "REJECT", reason);
  }

  const pendingStatus = await getStatus("PENDING_BARBER");
  if (String(booking.statusId) !== String(pendingStatus._id)) {
    throw new Error("INVALID_STATE");
  }

  const rejectedStatus = await getStatus("REJECTED");

  const updatedBooking = await Booking.findByIdAndUpdate(
    bookingId,
    {
      statusId: rejectedStatus._id,
      cancelReason: reason,
      holdExpiresAt: null,
      isActive: false,
    },
    {
      returnDocument: "after",
    },
  );

  await notifyBookingRejected(updatedBooking);
  await advanceQueue(updatedBooking.barberId);

  return {
    bookingId: updatedBooking._id,
    status: "REJECTED",
    reason,
    message: "Booking rejected successfully.",
  };
};

// ==========================================
// PAY BOOKING DEPOSIT
// ==========================================
// Confirms the booking and writes the deposit payment record. Asking again
// for a booking that is already paid returns the same result instead of an
// error or a second payment, so a double tap or a retry after a lost response
// is harmless.
export const payDeposit = (customerId, bookingId, options = {}) =>
  withLock(`pay:${String(bookingId)}`, () =>
    takeDeposit(customerId, bookingId, options),
  );

const paidResult = (booking, payment, extra = {}) => ({
  bookingId: booking._id,
  status: "CONFIRMED",
  appointmentCode: booking.appointmentCode,
  paymentId: payment._id,
  transactionId: payment.transactionId,
  paymentMethod: payment.paymentGateway,
  amountPaid: payment.amount,
  message: "Deposit paid. Booking confirmed.",
  ...extra,
});

const takeDeposit = async (customerId, bookingId, { paymentMethod } = {}) => {
  const booking = await Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  });

  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  const confirmedStatus = await getStatus("CONFIRMED");

  if (String(booking.statusId) === String(confirmedStatus._id)) {
    const payment = await ensureDepositPayment(booking);
    return paidResult(booking, payment, {
      alreadyPaid: true,
      message: "Deposit already paid. Booking is confirmed.",
    });
  }

  const pendingCustomerStatus = await getStatus("PENDING_CUSTOMER");

  if (String(booking.statusId) !== String(pendingCustomerStatus._id)) {
    throw new Error("INVALID_STATE");
  }

  if (!booking.holdExpiresAt || new Date(booking.holdExpiresAt) <= new Date()) {
    const expiredStatus = await getStatus("EXPIRED");

    await Booking.findOneAndUpdate(
      {
        _id: bookingId,
        customerId,
        statusId: pendingCustomerStatus._id,
        deletedAt: null,
      },
      {
        $set: {
          statusId: expiredStatus._id,
          isActive: false,
          holdExpiresAt: null,
        },
      },
      { new: true }
    );

    await advanceQueue(booking.barberId);
    throw new Error("TIMER_EXPIRED");
  }

  let updatedBooking;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      updatedBooking = await Booking.findOneAndUpdate(
        {
          _id: bookingId,
          customerId,
          statusId: pendingCustomerStatus._id,
          appointmentCode: null,
          holdExpiresAt: { $gt: new Date() },
          deletedAt: null,
        },
        {
          $set: {
            statusId: confirmedStatus._id,
            appointmentCode: generateAppointmentCode(),
            holdExpiresAt: null,
          },
        },
        {
          new: true,
          runValidators: true,
        }
      );
      break;
    } catch (error) {
      if (error.code !== 11000 || attempt === 2) {
        throw error;
      }
    }
  }

  if (!updatedBooking) {
    throw new Error("INVALID_STATE");
  }

  // The deposit record is part of confirming. If it cannot be saved the
  // booking goes back to waiting for payment (with its old timer) so the
  // customer can try again.
  let payment;
  try {
    // Points used on this booking are taken now, when the deposit is paid. If
    // the customer no longer has them the booking goes back to waiting.
    if (updatedBooking.loyaltyPointsRedeemed > 0) {
      await redeemPointsForBooking({
        customerId: updatedBooking.customerId,
        bookingId: updatedBooking._id,
        points: updatedBooking.loyaltyPointsRedeemed,
      });
    }
    const charge = await chargeDeposit({
      booking: updatedBooking,
      method: paymentMethod,
    });
    const successStatus = await getStatus("SUCCESS", "PAYMENT");
    payment = await paymentRepository.createPayment({
      bookingId: updatedBooking._id,
      statusId: successStatus._id,
      paymentGateway: charge.gateway,
      transactionId: charge.transactionId,
      amount: charge.amount,
      rawGatewayResponse: charge.rawGatewayResponse,
    });
  } catch (error) {
    await restorePointsQuietly(updatedBooking._id, "Payment could not be completed");
    await Booking.findOneAndUpdate(
      { _id: bookingId, statusId: confirmedStatus._id },
      {
        $set: {
          statusId: pendingCustomerStatus._id,
          appointmentCode: null,
          holdExpiresAt: booking.holdExpiresAt,
        },
      },
    );
    throw error;
  }

  // Notify customer and barber.
  // Notification errors must not undo successful confirmation.
  try {
    await notifyBookingConfirmed(updatedBooking);
  } catch (error) {
    console.error("Booking confirmation notification failed:", error);
  }

  await closeQueueForBooking(updatedBooking);

  return paidResult(updatedBooking, payment);
};
