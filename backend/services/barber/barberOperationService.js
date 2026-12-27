import Status from "../../model/statusModel.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import { withLock } from "../../utils/keyedLock.js";
import { awardVisitPoints } from "../customer/loyaltyService.js";
import { emitChatStatusUpdated } from "../chat/chatEventService.js";
import * as paymentRepository from "../../repository/paymentRepository.js";
import { appointmentStartOf } from "../booking/cancellationPolicy.js";
import {
  ensureDepositPayment,
  ensureRemainingPayment,
} from "../booking/depositPaymentService.js";
import {
  AUTO_NO_SHOW_AFTER_MINUTES,
  NO_SHOW_GRACE_MINUTES,
} from "../../config/bookingRules.js";
import { karachiDateString, karachiMinutes } from "../../utils/karachiTime.js";
import {
  deliverEventNow,
  recordLoyaltyCredited,
  recordVisitCompleted,
} from "../automation/automationEventService.js";
import {
  emitBookingStatusChanged,
  notifyBookingNoShow,
  notifyOwnerNoShow,
  notifyBookingCompleted,
} from "../notification/notificationService.js";

const roundMoney = (value) => Math.round(value * 100) / 100;

// What the customer still owes at the salon: the price minus the deposit.
export const remainingAmountOf = (booking) =>
  Math.max(
    0,
    roundMoney(booking.totalAmount - (booking.depositAmount ?? 0)),
  );

const getStatus = async (name) => {
  const status = await Status.findOne({ name, type: "BOOKING" });
  if (!status) throw new Error(`STATUS_NOT_FOUND_${name}`);
  return status;
};

// One at a time per barber, so two services cannot be started together.
export const startService = (barberUserId, bookingId, customerPresent) =>
  withLock(`start:${String(barberUserId)}`, () =>
    beginService(barberUserId, bookingId, customerPresent),
  );

const beginService = async (barberUserId, bookingId, customerPresent) => {
  const booking = await bookingRepository.findBookingByIdAndBarber(
    bookingId,
    barberUserId,
  );

  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  if (booking.statusId.name !== "CONFIRMED") {
    throw new Error("INVALID_STATE");
  }

  if (customerPresent !== true) {
    throw new Error("CUSTOMER_NOT_PRESENT");
  }

  // A service can only begin once its appointment time has arrived.
  const startsAt = appointmentStartOf(booking);
  if (Date.now() < startsAt.getTime()) {
    const error = new Error("TOO_EARLY_TO_START");
    error.details = { startsAt: startsAt.toISOString() };
    throw error;
  }

  const inProgressStatus = await getStatus("IN_PROGRESS");

  const current = await bookingRepository.findOtherBookingInStatus(
    barberUserId,
    inProgressStatus._id,
    bookingId,
  );
  if (current) {
    const error = new Error("ANOTHER_SERVICE_IN_PROGRESS");
    error.details = { bookingId: String(current._id) };
    throw error;
  }

  await bookingRepository.updateBookingStatus(
    bookingId,
    inProgressStatus._id,
  );

  emitBookingStatusChanged(booking, "IN_PROGRESS");

  return {
    bookingId,
    status: "IN_PROGRESS",
    totalAmount: booking.totalAmount,
    depositAmount: booking.depositAmount,
    // The barber is asked to confirm this amount when completing the service.
    remainingAmount: remainingAmountOf(booking),
    message: "Service started successfully.",
  };
};

// customerPaid: did the customer pay the rest of the price at the salon?
// Yes: the cash is recorded and the visit earns loyalty points. No: the
// service is still completed (the barber must not be stuck "in progress"),
// the unpaid amount is kept on the booking for the owner, and no points are
// awarded.
export const completeService = (barberUserId, bookingId, options = {}) =>
  withLock(`complete:${String(bookingId)}`, () =>
    finishService(barberUserId, bookingId, options),
  );

const finishService = async (barberUserId, bookingId, { customerPaid } = {}) => {
  const booking = await bookingRepository.findBookingByIdAndBarber(
    bookingId,
    barberUserId,
  );
  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  const completedStatus = await getStatus("COMPLETED");
  let completedAt = booking.actualEndTime;
  let remainingAmount = remainingAmountOf(booking);
  // Visits completed before this field existed count as paid.
  let remainingPaid = booking.remainingPaid !== false;

  if (booking.statusId.name === "COMPLETED") {
    // Retry of an earlier completion. Visits completed before actualEndTime
    // was recorded already received their points, so they are rejected.
    if (!completedAt) throw new Error("INVALID_STATE");
    remainingAmount = booking.remainingAmount ?? remainingAmount;
  } else {
    if (booking.statusId.name !== "IN_PROGRESS") {
      throw new Error("INVALID_STATE"); // Pehle start karna zaroori hai
    }
    if (typeof customerPaid !== "boolean") {
      throw new Error("PAYMENT_CONFIRMATION_REQUIRED");
    }
    completedAt = new Date();
    remainingPaid = customerPaid;
    // Only one of several simultaneous requests can make this transition.
    const updated = await bookingRepository.completeBookingIfInStatus(
      bookingId,
      booking.statusId._id,
      completedStatus._id,
      completedAt,
      { remainingPaid, remainingAmount },
    );
    if (!updated) {
      const current = await bookingRepository.findBookingByIdAndBarber(
        bookingId,
        barberUserId,
      );
      if (current?.statusId?.name !== "COMPLETED") {
        throw new Error("INVALID_STATE");
      }
      completedAt = current.actualEndTime;
      remainingPaid = current.remainingPaid !== false;
      remainingAmount = current.remainingAmount ?? remainingAmount;
    }
  }

  let pointsEarned = 0;
  if (remainingPaid) {
    if (remainingAmount > 0) {
      await ensureRemainingPayment(booking, remainingAmount);
    }
    pointsEarned = await awardVisitPoints({
      customerId: booking.customerId,
      bookingId: booking._id,
      totalAmount: booking.totalAmount,
    });
    // M7: store the event for n8n (does nothing while the feature is off).
    if (pointsEarned > 0) {
      const event = await recordLoyaltyCredited(booking._id);
      if (event) {
        deliverEventNow(event.eventId).catch((error) =>
          console.error("M7 send error:", error.message),
        );
      }
    }
  }

  // Chat becomes read-only: let both participants refresh their inbox.
  await emitChatStatusUpdated(booking._id, "COMPLETED");

  await notifyBookingCompleted(booking, {
    pointsAwarded: pointsEarned,
    remainingPaid,
    remainingAmount,
  });

  // M7 (P4-43): the review request is sent later by n8n (does nothing while
  // the feature is off). Paid or unpaid, the customer may review the visit.
  const visitEvent = await recordVisitCompleted(booking._id, completedAt ? new Date(completedAt) : new Date());
  if (visitEvent) {
    deliverEventNow(visitEvent.eventId).catch((error) =>
      console.error("M7 send error:", error.message),
    );
  }

  return {
    bookingId,
    status: "COMPLETED",
    completedAt,
    remainingAmount,
    remainingPaid,
    pointsAwarded: pointsEarned,
    message: remainingPaid
      ? `Service completed. Customer earned ${pointsEarned} loyalty points.`
      : `Service completed. PKR ${remainingAmount} is unpaid, so no loyalty points were awarded.`,
  };
};

const clockOf = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

// Run by the cron job. A visit that stayed confirmed long after its start time
// (the barber never started it or marked a no-show) is closed as a no-show.
export const autoMarkNoShows = async (now = new Date()) => {
  const cutoff = new Date(now.getTime() - AUTO_NO_SHOW_AFTER_MINUTES * 60 * 1000);
  const overdue = await bookingRepository.findConfirmedStartedBefore(
    karachiDateString(cutoff),
    clockOf(karachiMinutes(cutoff)),
  );

  let closed = 0;
  for (const booking of overdue) {
    try {
      // The visit may have been started a moment ago: the update only applies while CONFIRMED.
      const updated = await bookingRepository.markConfirmedBookingAsNoShow(booking._id);
      if (!updated) continue;
      const payment = await ensureDepositPayment(booking);
      await paymentRepository.markPaymentForfeited(
        payment._id,
        "Visit was never started; closed automatically as a no-show",
      );
      await notifyBookingNoShow(booking);
      await notifyOwnerNoShow(booking);
      closed += 1;
    } catch (error) {
      console.error("Auto no-show error:", error.message);
    }
  }
  return closed;
};

export const markNoShow = async (barberUserId, bookingId) => {
  const booking = await bookingRepository.findBookingByIdAndBarber(
    bookingId,
    barberUserId,
  );
  if (!booking) throw new Error("BOOKING_NOT_FOUND");

  // No-show sirf CONFIRMED booking pe ho sakta hai
  if (booking.statusId.name !== "CONFIRMED") {
    throw new Error("INVALID_STATE");
  }

  // Only after the customer has had a grace period past the start time.
  const allowedAt = new Date(
    appointmentStartOf(booking).getTime() + NO_SHOW_GRACE_MINUTES * 60 * 1000,
  );
  if (Date.now() < allowedAt.getTime()) {
    const error = new Error("TOO_EARLY_FOR_NO_SHOW");
    error.details = { allowedAt: allowedAt.toISOString() };
    throw error;
  }

  await bookingRepository.markBookingAsNoShow(bookingId, barberUserId);

  // The customer did not come, so the salon keeps the deposit.
  const payment = await ensureDepositPayment(booking);
  await paymentRepository.markPaymentForfeited(
    payment._id,
    "Customer did not show up",
  );

  await notifyBookingNoShow(booking);
  await notifyOwnerNoShow(booking);

  return {
    bookingId,
    status: "NO_SHOW",
    depositForfeited: true,
    forfeitedAmount: booking.depositAmount,
    message: "Booking marked as No-Show.",
  };
};
