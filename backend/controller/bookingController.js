import { getBookingQuote } from "../services/booking/bookingQuoteService.js";
import { getUpcomingBookings } from "../services/booking/upcomingBookingService.js";
import { getPastBookings } from "../services/booking/pastBookingService.js";
import { getBookingStatus } from "../services/booking/bookingStatusService.js";
import { calculateRefund } from "../services/booking/calculateRefundService.js";
import { getCancellationDetails } from "../services/booking/cancellationDetailsService.js";
import { getRefundStatus } from "../services/booking/refundStatusService.js";
import { getAppointmentCode } from "../services/booking/appointmentCodeService.js";
import { checkCancellationEligibility } from "../services/booking/cancellationEligibilityService.js";
import { requestBookingWithTimer } from "../services/booking/requestBookingService.js";
import { getBarberBookingRequestDetailsService } from "../services/booking/barberBookingRequestService.js";
import * as bookingActionService from "../services/booking/bookingActionService.js";
import * as offPeakBookingService from "../services/booking/offPeakBookingService.js";
import * as barberRescheduleService from "../services/booking/barberRescheduleService.js";
import * as barberOperationService from "../services/barber/barberOperationService.js";
import * as queueService from "../services/booking/queueService.js";

import {
  getMyBookings,
  getBookingById,
} from "../services/booking/getBookingService.js";

import { cancelBooking } from "../services/booking/cancelBookingService.js";

const getAuthUserId = (req) => req.user?.id ?? req.user?._id ?? req.userId;

const unauthorized = (res) =>
  res.status(401).json({
    success: false,
    message: "Authentication required",
  });

const handleError = (res, error, feature) => {
  if (error.message === "NOT_IMPLEMENTED") {
    return res.status(501).json({
      success: false,
      message: "This feature is not implemented yet",
      feature,
    });
  }

  if (error.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      ...(error.code && {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details && { details: error.details }),
        },
      }),
    });
  }

  console.error(`Booking controller error (${feature}):`, error);

  return res.status(500).json({
    success: false,
    message: "Internal server error",
  });
};

// Error with a code, in the envelope the app reads (`message` stays at the top
// level for screens that only read it).
const operationFailure = (res, statusCode, code, message, details) =>
  res.status(statusCode).json({
    success: false,
    message,
    error: { code, message, ...(details && { details }) },
  });

const run = async (res, feature, serviceCall, statusCode = 200) => {
  try {
    const data = await serviceCall();

    return res.status(statusCode).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleError(res, error, feature);
  }
};

export const createCustomerBooking = async (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  try {
    const result = await requestBookingWithTimer(userId, req.body);

    return res.status(201).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    if (error.message === "BARBER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Barber not found.",
      });
    }

    // Loyalty refusals (QUOTE_EXPIRED, INSUFFICIENT_POINTS, ...) carry their own status.
    if (error.statusCode && error.code) return handleError(res, error, "create booking");

    const refusals = {
      BARBER_ON_BREAK_NOW: [
        409,
        `Barber is on break. Please book after ${error.details?.endTime}.`,
      ],
      BARBER_ON_LEAVE: [409, "Barber is on leave at this time. Please choose another slot."],
      OFF_PEAK_DATE_NOT_ALLOWED: [
        400,
        error.details?.date
          ? `Barber is off duty right now. You can only book for ${error.details.date}.`
          : "Barber has no upcoming working day.",
      ],
      OFF_PEAK_TOO_SOON: [400, "Please choose a slot more than 1 hour from now."],
      CUSTOMER_HAS_ACTIVE_BOOKING: [
        409,
        "You already have an active booking or queue request. You can book again after it ends.",
      ],
      SLOT_NOT_AVAILABLE: [409, "This slot is already booked. Please select another slot or barber."],
      START_TIME_PASSED: [400, "This time has already passed. Please choose another slot."],
      DATE_TOO_FAR: [400, "You can book at most 30 days ahead."],
      SALON_CLOSED: [409, "The salon is closed on this day."],
      OUTSIDE_SALON_HOURS: [409, "Selected time is outside the salon's opening hours."],
      QUEUE_FULL: [409, "The queue for this slot is full. Please choose another slot."],
    };
    if (refusals[error.message]) {
      const [status, message] = refusals[error.message];
      return res.status(status).json({
        success: false,
        message,
        error: { code: error.message, message, details: error.details },
      });
    }

    if (error.message === "BARBER_ON_BREAK") {
      return res.status(400).json({
        success: false,
        error: {
          code: "BARBER_ON_BREAK",
          message:
            "Barber is currently on a scheduled break. Please choose another time.",
        },
      });
    }

    if (error.message === "BARBER_UNAVAILABLE_ON_DATE") {
      return res.status(400).json({
        success: false,
        message: "Barber is unavailable on the selected date.",
      });
    }

    if (error.message === "INVALID_SERVICES") {
      return res.status(400).json({
        success: false,
        message: "One or more selected services are invalid.",
      });
    }

    if (
      [
        "INVALID_START_TIME",
        "INVALID_DATE",
        "INVALID_BOOKING_DURATION",
      ].includes(error.message)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking details.",
      });
    }

    if (error.message === "BARBER_NOT_WORKING_THIS_DAY") {
      return res.status(400).json({
        success: false,
        error: {
          code: "BARBER_NOT_WORKING_THIS_DAY",
          message: "Barber is not working on the selected day.",
        },
      });
    }

    if (error.message === "OUTSIDE_WORKING_HOURS") {
      return res.status(400).json({
        success: false,
        error: {
          code: "OUTSIDE_WORKING_HOURS",
          message: "Selected time is outside the barber's working hours.",
        },
      });
    }

    if (error.message === "OVERLAPS_BREAK") {
      return res.status(409).json({
        success: false,
        error: {
          code: "OVERLAPS_BREAK",
          message:
            "Selected time overlaps the barber's scheduled break. Please choose another time.",
        },
      });
    }

    if (error.message === "SLOT_NOT_AVAILABLE") {
      return res.status(409).json({
        success: false,
        message: "This slot is already booked or on hold.",
      });
    }

    if (error.message === "PENDING_STATUS_NOT_FOUND") {
      console.error("PENDING_STATUS_NOT_FOUND:", error);

      return res.status(500).json({
        success: false,
        message: "Booking status configuration is missing.",
      });
    }

    console.error("Create customer booking error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const getCustomerBookings = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getCustomerBookings", () =>
    getMyBookings(userId, req.query),
  );
};

export const getBarberBookingRequestDetails = async (req, res) => {
  const barberUserId = getAuthUserId(req);
  const bookingId = req.params.bookingId;

  if (!barberUserId) {
    return unauthorized(res);
  }

  return run(
    res,
    "getBarberBookingRequestDetails",
    () =>
      getBarberBookingRequestDetailsService(
        barberUserId,
        bookingId
      )
  );
};

export const getCustomerBookingById = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getCustomerBookingById", () =>
    getBookingById(userId, req.params.bookingId),
  );
};

export const cancelCustomerBooking = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "cancelCustomerBooking", () =>
    cancelBooking(userId, req.params.bookingId, req.body),
  );
};

export const getCustomerUpcomingBookings = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getCustomerUpcomingBookings", () =>
    getUpcomingBookings(userId, req.query),
  );
};

export const getCustomerPastBookings = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getCustomerPastBookings", () =>
    getPastBookings(userId, req.query),
  );
};

export const getCustomerBookingStatus = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getCustomerBookingStatus", () =>
    getBookingStatus(userId, req.params.bookingId),
  );
};

export const getCustomerAppointmentCode = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "getCustomerAppointmentCode", () =>
    getAppointmentCode(userId, req.params.bookingId),
  );
};

export const getCancellationEligibility = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "checkCancellationEligibility", () =>
    checkCancellationEligibility(userId, req.params.bookingId),
  );
};

export const getCalculatedRefund = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "calculateRefund", () =>
    calculateRefund(userId, req.params.bookingId),
  );
};

export const getCustomerCancellationDetails = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "getCancellationDetails", () =>
    getCancellationDetails(userId, req.params.bookingId),
  );
};

export const getCustomerRefundStatus = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "getRefundStatus", () =>
    getRefundStatus(userId, req.params.bookingId),
  );
};

export const acceptBarberBooking = async (req, res) => {
  try {
    const barberUserId = getAuthUserId(req);
    if (!barberUserId) return unauthorized(res);

    const result = await bookingActionService.acceptBooking(
      barberUserId,
      req.params.bookingId,
    );
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    if (error.message === "BOOKING_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    if (error.message === "INVALID_STATE")
      return res
        .status(400)
        .json({ success: false, message: "Booking is not in PENDING state" });
    if (error.message === "TOO_LATE_TO_ACT")
      return res.status(400).json({
        success: false,
        message: "Less than 1 hour left for booking. Auto-cancelled.",
      });
    if (error.message === "TIMER_EXPIRED")
      return res.status(400).json({
        success: false,
        message: "Timer expired. Booking is now EXPIRED.",
      });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const rejectBarberBooking = async (req, res) => {
  try {
    const barberUserId = getAuthUserId(req);
    if (!barberUserId) return unauthorized(res);

    const result = await bookingActionService.rejectBooking(
      barberUserId,
      req.params.bookingId,
      req.body.reason,
    );
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    if (error.message === "BOOKING_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    if (error.message === "INVALID_STATE")
      return res
        .status(400)
        .json({ success: false, message: "Booking is not in PENDING state" });
    if (error.message === "TOO_LATE_TO_ACT")
      return res.status(400).json({
        success: false,
        message: "Less than 1 hour left for booking. Auto-cancelled.",
      });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const payBookingDeposit = async (req, res) => {
  try {
    const customerId = getAuthUserId(req);
    if (!customerId) return unauthorized(res);

    const result = await bookingActionService.payDeposit(
      customerId,
      req.params.bookingId,
      { paymentMethod: req.body?.paymentMethod },
    );
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    if (error.message === "BOOKING_NOT_FOUND")
      return operationFailure(res, 404, error.message, "Booking not found");
    if (error.message === "INVALID_STATE")
      return operationFailure(
        res,
        409,
        error.message,
        "Booking is not waiting for payment",
      );
    if (error.message === "TIMER_EXPIRED")
      return operationFailure(
        res,
        409,
        error.message,
        "Timer expired. Booking is now EXPIRED.",
      );
    if (error.statusCode && error.code)
      return operationFailure(res, error.statusCode, error.code, error.message);
    console.error("Booking controller error (payBookingDeposit):", error);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const respondToOffPeakBookingHandler = async (req, res) => {
  try {
    const barberUserId = getAuthUserId(req);
    const { action, reason } = req.body; // action: "ACCEPT" or "REJECT"

    const result = await offPeakBookingService.barberRespondToOffPeak(
      barberUserId,
      req.params.bookingId,
      action,
      reason,
    );
    return res.status(200).json({ success: true, message: result.message });
  } catch (error) {
    if (error.message === "BOOKING_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    if (error.message === "INVALID_STATE")
      return res
        .status(400)
        .json({ success: false, message: "Booking is not pending approval" });
    if (error.message === "TOO_LATE_TO_ACT")
      return res.status(400).json({
        success: false,
        message: "Less than 1 hour left for booking. Auto-cancelled.",
      });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

// Reschedule errors: [HTTP status, message].
const RESCHEDULE_REFUSALS = {
  BOOKING_NOT_FOUND: [404, "Booking not found."],
  BARBER_NOT_FOUND: [404, "Barber not found."],
  INVALID_STATE: [409, "This booking cannot be rescheduled in its current state."],
  TOO_LATE_TO_RESCHEDULE: [
    400,
    "An appointment cannot be rescheduled less than 1 hour before it starts.",
  ],
  NEW_TIME_TOO_SOON: [400, "The new time must be at least 1 hour from now."],
  NEW_TIME_SAME_AS_CURRENT: [400, "The new time is the same as the current time."],
  INVALID_DATE: [400, "Valid date is required (YYYY-MM-DD)."],
  INVALID_START_TIME: [400, "Valid start time is required (HH:MM)."],
  INVALID_BOOKING_DURATION: [400, "The appointment would run past midnight."],
  BARBER_NOT_WORKING_THIS_DAY: [409, "The barber does not work on that day."],
  OUTSIDE_WORKING_HOURS: [409, "The new time is outside the barber's working hours."],
  BARBER_ON_BREAK: [409, "The barber has a break at the new time."],
  BARBER_ON_LEAVE: [409, "The barber is on leave at the new time."],
  BARBER_UNAVAILABLE_ON_DATE: [409, "The barber is unavailable on that date."],
  DATE_TOO_FAR: [400, "You can book at most 30 days ahead."],
  SALON_CLOSED: [409, "The salon is closed on that day."],
  OUTSIDE_SALON_HOURS: [409, "The new time is outside the salon's opening hours."],
  NEW_SLOT_NOT_AVAILABLE: [409, "The new time is already booked or on hold."],
  RESCHEDULE_REQUEST_EXPIRED: [
    400,
    "The time to answer has passed. Your appointment stays as it was.",
  ],
  RESCHEDULE_SLOT_UNAVAILABLE: [
    409,
    "The new time is no longer available. Your appointment stays as it was.",
  ],
};

const rescheduleFailure = (res, error) => {
  const refusal = RESCHEDULE_REFUSALS[error.message];
  if (!refusal) {
    console.error("Reschedule error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: { code: "INTERNAL_ERROR", message: "Internal server error" },
    });
  }
  const [status, fixedMessage] = refusal;
  // The cutoff differs for off-peak bookings (the customer needs time to answer).
  const message =
    error.message === "TOO_LATE_TO_RESCHEDULE" && error.details?.isOffPeakBooking
      ? `An off-peak appointment cannot be rescheduled less than ${error.details.cutoffMinutes} minutes before it starts.`
      : fixedMessage;
  return res.status(status).json({
    success: false,
    message,
    error: { code: error.message, message, details: error.details },
  });
};

export const barberRequestReschedule = async (req, res) => {
  try {
    const barberUserId = getAuthUserId(req);
    if (!barberUserId) return unauthorized(res);
    const { newDate, newStartTime, reason } = req.body;
    const result = await barberRescheduleService.barberRescheduleRequest(
      barberUserId,
      req.params.bookingId,
      { newDate, newStartTime, reason },
    );
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    return rescheduleFailure(res, error);
  }
};

export const customerRespondReschedule = async (req, res) => {
  try {
    const customerId = getAuthUserId(req);
    if (!customerId) return unauthorized(res);
    const result = await barberRescheduleService.customerRespondToReschedule(
      customerId,
      req.params.bookingId,
      req.body.action,
    );
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    return rescheduleFailure(res, error);
  }
};

export const startBarberBooking = async (req, res) => {
  try {
    const barberUserId = getAuthUserId(req);
    if (!barberUserId) return unauthorized(res);

    const result = await barberOperationService.startService(
      barberUserId,
      req.params.bookingId,
      req.body?.customerPresent,
    );

    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    if (error.message === "BOOKING_NOT_FOUND")
      return res.status(404).json({
        success: false,
        message: "Booking not found or doesn't belong to you",
      });

    if (error.message === "INVALID_STATE")
      return res.status(400).json({
        success: false,
        message: "Booking is not in CONFIRMED state",
      });

    if (error.message === "ANOTHER_SERVICE_IN_PROGRESS") {
      const message = "Please complete your current service first.";
      return res.status(409).json({
        success: false,
        message,
        error: { code: error.message, message, details: error.details },
      });
    }

    if (error.message === "CUSTOMER_NOT_PRESENT")
      return res.status(400).json({
        success: false,
        message: "Please confirm that the customer is present",
      });

    if (error.message === "TOO_EARLY_TO_START")
      return operationFailure(
        res,
        409,
        error.message,
        "The appointment time has not arrived yet",
        error.details,
      );

    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const completeBarberBooking = async (req, res) => {
  try {
    const barberUserId = getAuthUserId(req);
    if (!barberUserId) return unauthorized(res);

    const result = await barberOperationService.completeService(
      barberUserId,
      req.params.bookingId,
      { customerPaid: req.body?.customerPaid },
    );
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    if (error.message === "BOOKING_NOT_FOUND")
      return res.status(404).json({
        success: false,
        message: "Booking not found or doesn't belong to you",
      });
    if (error.message === "INVALID_STATE")
      return res.status(400).json({
        success: false,
        message: "Booking must be IN_PROGRESS before completing",
      });
    if (error.message === "PAYMENT_CONFIRMATION_REQUIRED")
      return operationFailure(
        res,
        400,
        error.message,
        "Please confirm whether the customer paid the remaining amount",
      );
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const markBookingNoShow = async (req, res) => {
  try {
    const barberUserId = getAuthUserId(req);
    const result = await barberOperationService.markNoShow(
      barberUserId,
      req.params.bookingId,
    );
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    if (error.message === "BOOKING_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Booking not found" });
    if (error.message === "INVALID_STATE")
      return res
        .status(400)
        .json({
          success: false,
          message: "Only CONFIRMED bookings can be marked No-Show",
        });
    if (error.message === "TOO_EARLY_FOR_NO_SHOW")
      return operationFailure(
        res,
        409,
        error.message,
        "A no-show can be marked 10 minutes after the appointment start time",
        error.details,
      );
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const getQueueStatus = async (req, res) => {
  try {
    const customerId = getAuthUserId(req);
    if (!customerId) return unauthorized(res);

    const result = await queueService.getQueueStatus(req.params.queueId, customerId);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error.message === "QUEUE_NOT_FOUND") return res.status(404).json({ success: false, message: "Queue entry not found" });
    if (error.message === "UNAUTHORIZED") return res.status(403).json({ success: false, message: "Not your queue entry" });
    if (error.message === "INVALID_QUEUE_ID") return res.status(400).json({ success: false, message: "Invalid queue ID" });
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
};

export const getCustomerBookingQuote = async (req, res) => {
  try {
    const data = await getBookingQuote(getAuthUserId(req), req.body);
    return res.status(200).json({ success: true, data });
  } catch (error) {
    if (!error.statusCode) console.error("Booking quote error:", error);
    const message = error.statusCode ? error.message : "Internal server error";
    return res.status(error.statusCode || 500).json({
      success: false,
      message,
      error: { code: error.code || "SERVER_ERROR", message },
    });
  }
};

const queueErrors = {
  QUEUE_NOT_FOUND: [404, "Queue entry not found"],
  UNAUTHORIZED: [403, "Not your queue entry"],
  INVALID_QUEUE_ID: [400, "Invalid queue ID"],
  QUEUE_NOT_WAITING: [409, "You are no longer waiting in this queue"],
};

const runQueue = async (res, serviceCall) => {
  try {
    return res.status(200).json({ success: true, data: await serviceCall() });
  } catch (error) {
    const [status, message] = queueErrors[error.message] || [500, "Internal server error"];
    return res.status(status).json({
      success: false,
      message,
      error: { code: error.message, message },
    });
  }
};

export const getMyQueueEntry = (req, res) =>
  runQueue(res, () => queueService.getMyQueueEntry(getAuthUserId(req)));

export const leaveQueue = (req, res) =>
  runQueue(res, () => queueService.leaveQueue(req.params.queueId, getAuthUserId(req)));
