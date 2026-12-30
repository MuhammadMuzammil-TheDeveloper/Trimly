import express from "express";
import {
  GetSchedule,
  AddLeave,
  GetLeaves,
  DeleteLeave,
  GetUpcomingBookings,
  GetDailyTimeline,
  GetTodayAppointments,
  GetMyProfile,
  UpdateMyProfile,
  GetCompletedBookings,
  RequestScheduleUpdate,
  GetScheduleRequests,
  TakeBreak,
  GetActiveBreak,
  EndBreak,
  GetTodayBreaks,
  CancelBreak,
  GetMyStatistics,
  GetPendingBookingRequests,
} from "../controller/barberController.js";

import authenticate from "../middleware/Auth.js";
import { requiredRoles } from "../middleware/Access.js";
import { validateBody, validateParams, validateQuery } from "../middleware/validateBody.js";
import { ROLES } from "../config/role.js";
import { requireSalonAssociation } from "../middleware/requireSalon.js";

// Validations
import { addLeaveSchema } from "../validation/barber/leaveValidation.js";
import { timelineQuerySchema, paginationQuerySchema } from "../validation/barber/queryValidation.js";
import { leaveIdParamSchema } from "../validation/barber/paramsValidation.js";
import { updateProfileSchema } from "../validation/barber/profileValidation.js";
import { barberStatisticsQuerySchema } from "../validation/statistics/statisticsValidation.js";
import { takeBreakSchema, breakIdParamSchema } from "../validation/barber/breakValidation.js";
import { createScheduleRequestSchema } from "../validation/schedule/scheduleRequestValidation.js";
import { getBarberBookingRequestDetails } from "../controller/bookingController.js";

const router = express.Router();

// Apply Auth & RBAC to all routes in this file
router.use(authenticate);
router.use(requiredRoles(ROLES.BARBER));

// ==========================================
// PROFILE ROUTES (No Salon Required)
// ==========================================
router.get("/profile", GetMyProfile);
router.put("/profile", validateBody(updateProfileSchema), UpdateMyProfile);

// ==========================================
// ALL ROUTES BELOW REQUIRE A SALON
// ==========================================
router.use(requireSalonAssociation);

// Schedule (View only - SetSchedule removed)
router.get("/schedule", GetSchedule);
router.post("/schedule/send-request", validateBody(createScheduleRequestSchema), RequestScheduleUpdate);
router.get("/schedule/my-requests", GetScheduleRequests);

// Availability
router.get("/booking-requests", GetPendingBookingRequests);
router.get(
  "/booking-requests/:bookingId",
  getBarberBookingRequestDetails
);
// Leaves
router.post("/leaves", validateBody(addLeaveSchema), AddLeave);
router.get("/leaves", GetLeaves);
router.delete("/leaves/:leaveId", validateParams(leaveIdParamSchema), DeleteLeave);

// Dashboard & Operations
router.get("/dashboard/timeline", validateQuery(timelineQuerySchema), GetDailyTimeline);
router.get("/appointments/today", GetTodayAppointments);
router.get("/bookings/upcoming", validateQuery(paginationQuerySchema), GetUpcomingBookings);
router.get("/bookings/completed", validateQuery(paginationQuerySchema), GetCompletedBookings);

// Personal statistics
router.get("/statistics", validateQuery(barberStatisticsQuerySchema), GetMyStatistics);

// Barber Break
router.post("/break", validateBody(takeBreakSchema), TakeBreak);
router.get("/break/active", GetActiveBreak);
router.delete("/break/active", EndBreak);
router.get("/break/today", GetTodayBreaks);
router.delete("/break/:breakId", validateParams(breakIdParamSchema), CancelBreak);
export default router;