import express from "express";
import {
  ReviewScheduleRequest,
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
  RegisterSalon,
  UpdateSalonPolicy,
  GetOwnerSalons,
  GetSalonStatistics,
  GetBarberStatistics,
} from "../controller/ownerController.js";
import authenticate from "../middleware/Auth.js";
import { requiredRoles } from "../middleware/Access.js";
import { requireApprovedSalonOwner } from "../middleware/requireApprovedSalonOwner.js";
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

// Validations
import { reviewScheduleSchema } from "../validation/schedule/scheduleRequestValidation.js";
import { ownerSetScheduleSchema } from "../validation/schedule/ownerScheduleValidation.js";
import { barberProfileIdParamSchema } from "../validation/schedule/paramValidation.js";
import {
  createSalonSchema,
  updatePolicySchema,
  branchIdParamSchema,
} from "../validation/owner/salonValidation.js";
import { paginationQuerySchema } from "../validation/barber/queryValidation.js"; 
import {
  addBarberSchema,
  removeBarberSchema,
  listBarbersQuerySchema,
  barberBookingsQuerySchema,
  ownerEditScheduleSchema,
  setBarberUnavailabilitySchema,
  substituteBookingSchema,
} from "../validation/owner/barberManagementValidation.js";
import { ownerStatisticsQuerySchema } from "../validation/statistics/statisticsValidation.js";
import { listServicesQuerySchema, createServiceSchema, updateServiceSchema, serviceIdParamSchema} from "../validation/owner/ownerServiceValidation.js";

import { GetOwnerReviews } from "../controller/reviewController.js";
import { ownerReviewsQuerySchema } from "../validation/review/reviewValidation.js";

const router = express.Router();

router.use(authenticate);
router.use(requiredRoles(ROLES.SALON_OWNER));
// Owner features unlock only after Super Admin approval of the salon request.
router.use(requireApprovedSalonOwner);

// ==========================================
// Reviews
// ==========================================
router.get("/reviews", validateQuery(ownerReviewsQuerySchema), GetOwnerReviews);

// ==========================================
// Barber Management
// ==========================================
router.post("/barbers/add", validateBody(addBarberSchema), AddBarber);
router.patch("/barbers/:barberProfileId/remove", validateParams(barberProfileIdParamSchema), validateBody(removeBarberSchema), RemoveBarber);

// ==========================================
// Schedule Approval
// ==========================================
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

// ==========================================
// Salon Management
// ==========================================
router.post("/salon", validateBody(createSalonSchema), RegisterSalon);
router.put("/salon/:branchId/policy", validateParams(branchIdParamSchema), validateBody(updatePolicySchema), UpdateSalonPolicy);
router.get("/salons", GetOwnerSalons);

// Off-peak discount suggestions (P4-39)
router.get("/discount-suggestions", validateQuery(listDiscountSuggestionsQuerySchema), GetDiscountSuggestions);
router.patch("/discount-suggestions/:suggestionId/accept", validateParams(suggestionIdParamSchema), validateBody(acceptDiscountSuggestionSchema), AcceptDiscountSuggestion);
router.patch("/discount-suggestions/:suggestionId/ignore", validateParams(suggestionIdParamSchema), validateBody(ignoreDiscountSuggestionSchema), IgnoreDiscountSuggestion);

export default router;