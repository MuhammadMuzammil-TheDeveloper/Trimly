import express from "express";
import {
  createCustomerBooking,
  getCustomerBookings,
  getCustomerBookingById,
  cancelCustomerBooking,
  getCustomerUpcomingBookings,
  getCustomerPastBookings,
  getCustomerBookingStatus,
  getCustomerAppointmentCode,
  getCancellationEligibility,
  getCalculatedRefund,
  getCustomerCancellationDetails,
  getCustomerRefundStatus,
  acceptBarberBooking,
  rejectBarberBooking,
  payBookingDeposit,
  respondToOffPeakBookingHandler,
  barberRequestReschedule,
  customerRespondReschedule,
  startBarberBooking,
  completeBarberBooking,
  markBookingNoShow,
  getQueueStatus,
  getCustomerBookingQuote,
  getMyQueueEntry,
  leaveQueue,
} from "../controller/bookingController.js";

import authenticate from "../middleware/Auth.js";
import { requiredRoles } from "../middleware/Access.js";
import { validateBody, validateParams } from "../middleware/validateBody.js"; // Updated import
import { ROLES } from "../config/role.js";

import { createBookingSchema, offPeakBookingSchema, bookingQuoteSchema } from "../validation/booking/createBookingValidation.js";
import { rejectBookingSchema, offPeakActionSchema, barberRescheduleSchema, respondRescheduleSchema, startServiceSchema, payDepositSchema, completeServiceSchema } from "../validation/booking/bookingActionValidation.js";
import { bookingIdParamSchema, queueIdParamSchema } from "../validation/booking/paramValidation.js"; // Import param validations

const router = express.Router();

router.use(authenticate);

// ==========================================
// CUSTOMER ROUTES
// ==========================================

router.post("/", requiredRoles(ROLES.CUSTOMER), validateBody(createBookingSchema), createCustomerBooking);
router.post("/off-peak", requiredRoles(ROLES.CUSTOMER), validateBody(offPeakBookingSchema), createCustomerBooking);

router.post("/quote", requiredRoles(ROLES.CUSTOMER), validateBody(bookingQuoteSchema), getCustomerBookingQuote);

router.get("/", requiredRoles(ROLES.CUSTOMER), getCustomerBookings);
router.get("/upcoming", requiredRoles(ROLES.CUSTOMER), getCustomerUpcomingBookings);
router.get("/past", requiredRoles(ROLES.CUSTOMER), getCustomerPastBookings);

// IMPORTANT: Queue route must come BEFORE /:bookingId routes
router.get("/queue", requiredRoles(ROLES.CUSTOMER), getMyQueueEntry);
router.delete("/queue/:queueId", requiredRoles(ROLES.CUSTOMER), validateParams(queueIdParamSchema), leaveQueue);
router.get("/queue/:queueId", requiredRoles(ROLES.CUSTOMER), validateParams(queueIdParamSchema), getQueueStatus);

// validateParams added to all routes with :bookingId
router.get("/:bookingId", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), getCustomerBookingById);
router.get("/:bookingId/status", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), getCustomerBookingStatus);
router.get("/:bookingId/appointment-code", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), getCustomerAppointmentCode);

router.patch("/:bookingId/cancel", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), cancelCustomerBooking);
router.patch("/:bookingId/pay", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), validateBody(payDepositSchema), payBookingDeposit);
router.patch("/:bookingId/respond-reschedule", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), validateBody(respondRescheduleSchema), customerRespondReschedule);

// Refund/Cancellation routes
router.get("/:bookingId/cancellation-eligibility", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), getCancellationEligibility);
router.get("/:bookingId/calculate-refund", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), getCalculatedRefund);
router.get("/:bookingId/cancellation-details", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), getCustomerCancellationDetails);
router.get("/:bookingId/refund-status", requiredRoles(ROLES.CUSTOMER), validateParams(bookingIdParamSchema), getCustomerRefundStatus);

// ==========================================
// BARBER ROUTES
// ==========================================

router.patch("/:bookingId/accept", requiredRoles(ROLES.BARBER), validateParams(bookingIdParamSchema), acceptBarberBooking);
router.patch("/:bookingId/reject", requiredRoles(ROLES.BARBER), validateParams(bookingIdParamSchema), validateBody(rejectBookingSchema), rejectBarberBooking);
router.patch("/:bookingId/off-peak-respond", requiredRoles(ROLES.BARBER), validateParams(bookingIdParamSchema), validateBody(offPeakActionSchema), respondToOffPeakBookingHandler);
router.patch("/:bookingId/barber-reschedule", requiredRoles(ROLES.BARBER), validateParams(bookingIdParamSchema), validateBody(barberRescheduleSchema), barberRequestReschedule);
router.patch(
  "/:bookingId/start",
  requiredRoles(ROLES.BARBER),
  validateParams(bookingIdParamSchema),
  validateBody(startServiceSchema),
  startBarberBooking,
);
router.patch("/:bookingId/complete", requiredRoles(ROLES.BARBER), validateParams(bookingIdParamSchema), validateBody(completeServiceSchema), completeBarberBooking);
router.patch("/:bookingId/no-show", requiredRoles(ROLES.BARBER), validateParams(bookingIdParamSchema), markBookingNoShow);

export default router;