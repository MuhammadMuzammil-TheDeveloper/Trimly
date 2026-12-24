import express from "express";
import {
  ReviewScheduleRequest,
  EnableBarberMode,
  SetBarberAvailability,
  GetScheduleRequests,
  SetBarberSchedule,
  GetBarberSchedule,
  AddBarber,
  RemoveBarber,
  GetBarbersList,
  GetBarberDetail,
  GetBarberBookings,
  OwnerEditBarberSchedule,
  GetServicesList,
  GetCategories,
  CreateService,
  UpdateService,
  DeleteService,
  GetServicePriceHistory,
  SetBarberUnavailability,
  SubstituteBarberBooking,
  GetBookingsNeedingSubstitute,
  GetSubstituteOptions,
  OwnerCancelBooking,
  UpdateSalonPolicy,
  GetOwnerSalons,
  GetSalonStatistics,
  GetBarberStatistics,
} from "../controller/ownerController.js";
import authenticate from "../middleware/Auth.js";
import { requiredRoles } from "../middleware/Access.js";
import requireOperatingBranch from "../middleware/requireOperatingBranch.js";
import uploadSalonPhoto from "../middleware/uploadSalonPhoto.js";
import {
  StartApplication,
  ListApplications,
  GetApplication,
  UpdateApplication,
  preflightPhotoUpload,
  UploadApplicationPhoto,
  RemoveApplicationPhoto,
  SubmitApplication,
  GetOwnPhotoContent,
  RegisterSalon,
} from "../controller/salonApplicationController.js";
import {
  idParamSchema,
  photoParamSchema,
  startApplicationSchema,
  updateApplicationSchema,
  submitApplicationSchema,
  removePhotoSchema,
} from "../validation/owner/salonApplicationValidation.js";
import { validateBody, validateParams, validateQuery } from "../middleware/validateBody.js";
import { ROLES } from "../config/role.js";
import {
  GetDiscountSuggestions,
  AcceptDiscountSuggestion,
  IgnoreDiscountSuggestion,
} from "../controller/discountSuggestionController.js";
import {
  listDiscountSuggestionsQuerySchema,
  suggestionIdParamSchema,
  acceptDiscountSuggestionSchema,
  ignoreDiscountSuggestionSchema,
} from "../validation/owner/discountSuggestionValidation.js";
import {
  CreateServiceDiscount,
  ListServiceDiscounts,
  CancelServiceDiscount,
} from "../controller/serviceDiscountController.js";
import {
  createServiceDiscountSchema,
  listServiceDiscountsQuerySchema,
  discountIdParamSchema,
  cancelServiceDiscountSchema,
} from "../validation/owner/serviceDiscountValidation.js";

// Validations
import { reviewScheduleSchema, listScheduleRequestsQuerySchema } from "../validation/schedule/scheduleRequestValidation.js";
import { ownerSetScheduleSchema } from "../validation/schedule/ownerScheduleValidation.js";
import { barberProfileIdParamSchema } from "../validation/schedule/paramValidation.js";
import {
  updatePolicySchema,
  branchIdParamSchema,
} from "../validation/owner/salonValidation.js";
import { paginationQuerySchema } from "../validation/barber/queryValidation.js"; 
import {
  addBarberSchema,
  ownerBarberModeSchema,
  removeBarberSchema,
  listBarbersQuerySchema,
  barberBookingsQuerySchema,
  ownerEditScheduleSchema,
  setBarberUnavailabilitySchema,
  setBarberAvailabilitySchema,
  substituteBookingSchema,
  needsSubstituteQuerySchema,
  substituteOptionsQuerySchema,
  bookingIdParamSchema,
  ownerCancelBookingSchema,
} from "../validation/owner/barberManagementValidation.js";
import { ownerStatisticsQuerySchema } from "../validation/statistics/statisticsValidation.js";
import { listServicesQuerySchema, createServiceSchema, updateServiceSchema, serviceIdParamSchema} from "../validation/owner/ownerServiceValidation.js";

import { GetOwnerReviews } from "../controller/reviewController.js";
import { ownerReviewsQuerySchema } from "../validation/review/reviewValidation.js";

const router = express.Router();

router.use(authenticate);
router.use(requiredRoles(ROLES.SALON_OWNER));

// ==========================================
// Salon applications (a new owner needs no prior approval)
// Each location is reviewed on its own by a system admin.
// ==========================================
router.post("/salon-applications", validateBody(startApplicationSchema), StartApplication);
router.get("/salon-applications", ListApplications);
router.get("/salon-applications/:id", validateParams(idParamSchema), GetApplication);
router.patch("/salon-applications/:id", validateParams(idParamSchema), validateBody(updateApplicationSchema), UpdateApplication);
router.post(
  "/salon-applications/:id/photos",
  validateParams(idParamSchema),
  preflightPhotoUpload,
  uploadSalonPhoto,
  UploadApplicationPhoto,
);
router.delete(
  "/salon-applications/:id/photos/:assetId",
  validateParams(photoParamSchema),
  validateBody(removePhotoSchema),
  RemoveApplicationPhoto,
);
router.get("/salon-applications/:id/photos/:assetId/content", validateParams(photoParamSchema), GetOwnPhotoContent);
router.post("/salon-applications/:id/submit", validateParams(idParamSchema), validateBody(submitApplicationSchema), SubmitApplication);

// Single-call submission (kept for existing clients) and the list of salons
// the owner can run.
router.post("/salon", RegisterSalon);
router.get("/salons", GetOwnerSalons);

// Everything below works for APPROVED salons only (checked per salon).
router.use(requireOperatingBranch);
// Path parameters are not known to router.use above, so the same check runs
// again once a route with one of these parameters matches.
for (const name of ["branchId", "barberProfileId", "serviceId", "requestId", "suggestionId"]) {
  router.param(name, (req, res, next) => requireOperatingBranch(req, res, next));
}

// ==========================================
// Reviews
// ==========================================
router.get("/reviews", validateQuery(ownerReviewsQuerySchema), GetOwnerReviews);

// ==========================================
// Barber Management
// ==========================================
router.post("/barbers/add", validateBody(addBarberSchema), AddBarber);
// The owner also works as a barber (same account, both roles)
router.post("/barber-mode", validateBody(ownerBarberModeSchema), EnableBarberMode);
router.patch("/barbers/:barberProfileId/remove", validateParams(barberProfileIdParamSchema), validateBody(removeBarberSchema), RemoveBarber);

// ==========================================
// Schedule Approval
// ==========================================
router.get("/schedule/requests", validateQuery(listScheduleRequestsQuerySchema), GetScheduleRequests);
router.patch("/schedule/approve-request/:requestId", validateBody(reviewScheduleSchema), ReviewScheduleRequest);

// ==========================================
// Owner Sets Barber Schedule
// ==========================================
router.get("/barbers/:barberProfileId/schedule", validateParams(barberProfileIdParamSchema), GetBarberSchedule);
router.post("/barbers/:barberProfileId/schedule", validateParams(barberProfileIdParamSchema), validateBody(ownerSetScheduleSchema), SetBarberSchedule);
router.put("/barbers/:barberProfileId/schedule", validateParams(barberProfileIdParamSchema), validateBody(ownerEditScheduleSchema), OwnerEditBarberSchedule); // Owner edit schedule - 7 days delay

// Barber List With Pagination
router.get("/barbers", validateQuery(listBarbersQuerySchema), GetBarbersList);

// Statistics (branchId required in query)
router.get("/statistics", validateQuery(ownerStatisticsQuerySchema), GetSalonStatistics);
router.get("/barbers/:barberProfileId/statistics", validateParams(barberProfileIdParamSchema), validateQuery(ownerStatisticsQuerySchema), GetBarberStatistics);

// Get Barber Details
router.get("/barbers/:barberProfileId", validateParams(barberProfileIdParamSchema), GetBarberDetail);

// Get Barber Booking Details
router.get("/barbers/:barberProfileId/bookings", validateParams(barberProfileIdParamSchema), validateQuery(barberBookingsQuerySchema), GetBarberBookings);

// List all services with their history
router.get("/services", validateQuery(listServicesQuerySchema), GetServicesList);

// All Categories
router.get("/categories", GetCategories);

// Create service
router.post("/services", validateBody(createServiceSchema), CreateService);

// Update Service
router.put("/services/:serviceId", validateParams(serviceIdParamSchema), validateBody(updateServiceSchema), UpdateService);

// Delete Service
router.delete("/services/:serviceId", validateParams(serviceIdParamSchema), DeleteService);

// Audit log for price history
router.get("/services/:serviceId/history", validateParams(serviceIdParamSchema), validateQuery(paginationQuerySchema), GetServicePriceHistory);

// Toggle for barber
// Owner switches a barber on or off for bookings
router.patch(
  "/barbers/:barberProfileId/availability",
  validateParams(barberProfileIdParamSchema),
  validateBody(setBarberAvailabilitySchema),
  SetBarberAvailability,
);

router.patch(
  "/barbers/:barberProfileId/unavailability",
  validateParams(barberProfileIdParamSchema),
  validateBody(setBarberUnavailabilitySchema),
  SetBarberUnavailability,
);

// Substitute barber in case of toggle
router.patch(
  "/bookings/substitute",
  validateBody(substituteBookingSchema),
  SubstituteBarberBooking,
);

// Paid bookings whose barber cannot serve them (unavailable, left the salon).
router.get(
  "/bookings/needs-substitute",
  validateQuery(needsSubstituteQuerySchema),
  GetBookingsNeedingSubstitute,
);

// Recommendation-style list of the barbers who can take one booking.
router.get(
  "/bookings/:bookingId/substitute-options",
  validateParams(bookingIdParamSchema),
  validateQuery(substituteOptionsQuerySchema),
  GetSubstituteOptions,
);

// No substitute available: cancel the booking, the deposit is refunded.
router.patch(
  "/bookings/:bookingId/cancel",
  validateParams(bookingIdParamSchema),
  validateBody(ownerCancelBookingSchema),
  OwnerCancelBooking,
);

// ==========================================
// Salon Management
// ==========================================
router.put("/salon/:branchId/policy", validateParams(branchIdParamSchema), validateBody(updatePolicySchema), UpdateSalonPolicy);

// Off-peak discount suggestions (P4-39)
router.get("/discount-suggestions", validateQuery(listDiscountSuggestionsQuerySchema), GetDiscountSuggestions);
router.patch("/discount-suggestions/:suggestionId/accept", validateParams(suggestionIdParamSchema), validateBody(acceptDiscountSuggestionSchema), AcceptDiscountSuggestion);
router.patch("/discount-suggestions/:suggestionId/ignore", validateParams(suggestionIdParamSchema), validateBody(ignoreDiscountSuggestionSchema), IgnoreDiscountSuggestion);

// Date and time specific service discounts (manual and from suggestions)
router.post("/discounts", validateBody(createServiceDiscountSchema), CreateServiceDiscount);
router.get("/discounts", validateQuery(listServiceDiscountsQuerySchema), ListServiceDiscounts);
router.patch("/discounts/:discountId/cancel", validateParams(discountIdParamSchema), validateBody(cancelServiceDiscountSchema), CancelServiceDiscount);

export default router;