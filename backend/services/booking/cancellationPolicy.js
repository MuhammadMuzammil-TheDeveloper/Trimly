// One place for the customer cancellation rules, shared by the cancel action,
// the eligibility check and the refund estimate so they can never disagree.
//
// Rules:
// - A customer can cancel until the appointment starts.
// - Before the deposit is paid (the barber is still deciding, or the customer
//   has not paid yet) nothing is charged and nothing is forfeited.
// - Once the deposit is paid, cancelling forfeits it, whenever it happens.
// - Exception: if the salon changed the barber (substitutedAt), cancelling
//   more than 60 minutes before the start refunds the whole deposit.
// - Cancelling 60 minutes or less before the start is a LATE_CANCEL, which
//   feeds the no-show risk score. Earlier than that is a normal cancel.
// - While the barber's new time is waiting for an answer, the customer must
//   accept or reject it; rejecting refunds the whole deposit.

export const LATE_CANCEL_MINUTES = 60;

// Statuses a customer may cancel from.
export const CANCELLABLE_STATUSES = [
  "PENDING",
  "PENDING_BARBER",
  "PENDING_CUSTOMER",
  "PENDING_BARBER_APPROVAL",
  "CONFIRMED",
];

// Statuses in which the deposit has already been paid.
export const DEPOSIT_PAID_STATUSES = ["PENDING_BARBER_APPROVAL", "CONFIRMED"];

export const appointmentStartOf = (booking) =>
  new Date(
    `${booking.bookingDate.toISOString().slice(0, 10)}T${booking.startTime}:00+05:00`,
  );

// Decides what cancelling this booking would mean right now.
export const evaluateCancellation = (booking, now = new Date()) => {
  const status = booking.statusId?.name;
  const depositPaid = DEPOSIT_PAID_STATUSES.includes(status);
  const minutesToStart = (appointmentStartOf(booking) - now) / 60000;

  const result = {
    status,
    eligible: false,
    code: null,
    reason: "",
    depositPaid,
    forfeitsDeposit: false,
    refundsDeposit: false,
    isLateCancel: false,
    minutesToStart,
  };

  if (status === "CANCELLED") {
    return { ...result, code: "ALREADY_CANCELLED", reason: "Booking is already cancelled" };
  }
  if (status === "COMPLETED") {
    return { ...result, code: "ALREADY_COMPLETED", reason: "Completed booking cannot be cancelled" };
  }
  if (status === "PENDING_CUSTOMER_RESCHEDULE") {
    return {
      ...result,
      code: "RESCHEDULE_PENDING",
      reason:
        "The barber proposed a new time. Accept or reject it first; rejecting refunds your deposit.",
    };
  }
  if (!CANCELLABLE_STATUSES.includes(status)) {
    return {
      ...result,
      code: "INVALID_STATE",
      reason: "Booking cannot be cancelled in its current status",
    };
  }
  if (minutesToStart <= 0) {
    return { ...result, code: "ALREADY_STARTED", reason: "Appointment has already started" };
  }

  // The salon owner gave the booking to another barber: the customer did not
  // choose that, so cancelling more than 60 minutes ahead refunds the deposit.
  // Inside the last 60 minutes it is a late cancel like any other.
  const refundsDeposit =
    depositPaid &&
    Boolean(booking.substitutedAt) &&
    minutesToStart > LATE_CANCEL_MINUTES;

  return {
    ...result,
    eligible: true,
    reason: "Booking can be cancelled",
    forfeitsDeposit: depositPaid && !refundsDeposit,
    refundsDeposit,
    isLateCancel: minutesToStart <= LATE_CANCEL_MINUTES,
  };
};
