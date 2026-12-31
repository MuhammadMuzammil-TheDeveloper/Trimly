import { getPendingBookingRequests } from "../services/notification/notificationService.js";
import * as barberService from "../services/barber/barberScheduleService.js";
import * as barberAvailabilityService from "../services/barber/barberAvailabilityService.js";
import * as barberDashboardService from "../services/barber/barberDashboardService.js";
import * as barberProfileService from "../services/barber/barberProfileService.js";
import * as scheduleRequestService from "../services/barber/barberScheduleRequestService.js";
import * as barberBreakService from "../services/barber/barberBreakService.js";
import * as statisticsService from "../services/statistics/statisticsService.js";

export const GetSchedule = async (req, res) => {
  try {
    const userId = req.user.id; // Auth middleware se aayega
    const schedule = await barberService.getBarberSchedule(userId);
    return res.status(200).json({ success: true, data: schedule });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "PROFILE_NOT_FOUND",
          message: "Barber profile not found",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const AddLeave = async (req, res) => {
  try {
    const userId = req.user.id;
    const leaveData = req.body;

    const leave = await barberAvailabilityService.addTemporaryLeave(
      userId,
      leaveData,
    );
    return res.status(201).json({
      success: true,
      message: "Leave added successfully",
      data: leave,
    });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: { code: error.message, message: "Profile not found" },
      });
    if (["INVALID_LEAVE_DATE", "LEAVE_IN_PAST"].includes(error.message))
      return res.status(400).json({
        success: false,
        error: {
          code: error.message,
          message:
            error.message === "LEAVE_IN_PAST"
              ? "Leave cannot be added for a past date"
              : "Leave date is not a valid date",
        },
      });
    if (error.message === "LEAVE_HAS_BOOKINGS")
      return res.status(409).json({
        success: false,
        error: {
          code: error.message,
          message:
            "You have a booking in this time. Ask your salon owner to give it to another barber or cancel it first",
        },
      });
    if (error.message === "LEAVE_OVERLAP")
      return res.status(409).json({
        success: false,
        error: {
          code: error.message,
          message: "You already have a leave that overlaps this time",
        },
      });
    if (error.message === "INVALID_TIME_RANGE")
      return res.status(400).json({
        success: false,
        error: {
          code: error.message,
          message: "End time must be greater than start time",
        },
      });
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetLeaves = async (req, res) => {
  try {
    const userId = req.user.id;
    const leaves = await barberAvailabilityService.getMyLeaves(userId);
    return res.status(200).json({ success: true, data: leaves });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: { code: error.message, message: "Profile not found" },
      });
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const DeleteLeave = async (req, res) => {
  try {
    const userId = req.user.id;
    const { leaveId } = req.params;
    await barberAvailabilityService.removeLeave(userId, leaveId);
    return res
      .status(200)
      .json({ success: true, message: "Leave removed successfully" });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: { code: error.message, message: "Profile not found" },
      });
    if (error.message === "LEAVE_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: { code: error.message, message: "Leave not found" },
      });
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetDailyTimeline = async (req, res) => {
  try {
    const userId = req.user.id;
    const dateString = res.locals.validatedQuery.date; // e.g., ?date=2026-11-15

    if (!dateString || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_DATE", message: "Date must be YYYY-MM-DD" },
      });
    }

    const timeline = await barberDashboardService.getBarberDailyTimeline(
      userId,
      dateString,
    );

    return res.status(200).json({
      success: true,
      data: timeline,
    });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "PROFILE_NOT_FOUND",
          message: "Barber profile not found",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetPendingBookingRequests = async (req, res) => {
  try {
    const requests = await getPendingBookingRequests(req.user.id);
    return res.status(200).json({
      success: true,
      message: "Pending booking requests",
      data: { requests },
    });
  } catch (error) {
    console.error("Pending requests error:", error.message);
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetUpcomingBookings = async (req, res) => {
  try {
    const barberUserId = req.user.id;
    const result = await barberDashboardService.getBarberUpcomingBookings(
      barberUserId,
      req.query,
    );

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    if (error.message === "INVALID_PAGINATION") {
      return res.status(400).json({
        success: false,
        error: {
          code: error.message,
          message: "Invalid page or limit values",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetCompletedBookings = async (req, res) => {
  try {
    const result = await barberDashboardService.getCompletedBookings(
      req.user.id,
      req.query,
    );
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const GetTodayAppointments = async (req, res) => {
  try {
    const barberUserId = req.user.id;
    const result =
      await barberDashboardService.getTodayAppointments(barberUserId);

    return res.status(200).json({
      success: true,
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetMyProfile = async (req, res) => {
  try {
    const profile = await barberProfileService.getMyProfile(req.user.id);
    return res.status(200).json({ success: true, data: profile });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: {
          code: "PROFILE_NOT_FOUND",
          message:
            "You are not part of any salon yet. Ask a salon owner to add you using your phone number.",
        },
      });
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const UpdateMyProfile = async (req, res) => {
  try {
    const updated = await barberProfileService.updateMyProfile(
      req.user.id,
      req.body,
    );
    return res
      .status(200)
      .json({ success: true, message: "Profile updated", data: updated });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: {
          code: "PROFILE_NOT_FOUND",
          message: "Barber profile not found. You are not part of any salon yet.",
        },
      });
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const RequestScheduleUpdate = async (req, res) => {
  try {
    const request = await scheduleRequestService.createScheduleRequest(
      req.user.id,
      req.body.schedule,
    );
    return res.status(201).json({
      success: true,
      message: "Request submitted for owner approval",
      data: request,
    });
  } catch (error) {
    console.error("========== SCHEDULE REQUEST ERROR ==========");
    console.error(error);
    console.error("Error message:", error.message);
    console.error("Stack:", error.stack);
    console.error("=============================================");

    if (error.message === "PENDING_REQUEST_EXISTS") {
      return res.status(409).json({
        success: false,
        message: "You already have a pending request",
      });
    }

    return res.status(500).json({
      success: false,
      message: error.message || "Internal server error",
    });
  }
};

export const GetScheduleRequests = async (req, res) => {
  try {
    const requests = await scheduleRequestService.getBarberRequests(
      req.user.id,
    );
    return res.status(200).json({ success: true, data: requests });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

// Keeps the old top-level "message" for the current app and adds the standard error envelope.
const breakError = (res, status, code, message, details) =>
  res.status(status).json({
    success: false,
    message,
    error: { code, message, ...(details ? { details } : {}) },
  });

export const TakeBreak = async (req, res) => {
  try {
    const result = await barberBreakService.takeBreak(req.user.id, req.body);
    return res
      .status(201)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    const { details } = error;

    switch (error.message) {
      case "PROFILE_NOT_FOUND":
        return breakError(res, 404, "PROFILE_NOT_FOUND", "Profile not found");
      case "BREAK_LIMIT_EXCEEDED":
        return breakError(
          res,
          400,
          "BREAK_LIMIT_EXCEEDED",
          "Daily break limit exceeded",
          details,
        );
      case "ACTIVE_BOOKING_EXISTS":
        return breakError(
          res,
          400,
          "ACTIVE_BOOKING_EXISTS",
          "Cannot take break during active booking",
          details,
        );
      case "BREAK_CONFLICTS_WITH_BOOKING":
        return breakError(
          res,
          409,
          "BREAK_CONFLICTS_WITH_BOOKING",
          `You have a booking from ${details.startTime} to ${details.endTime} that overlaps this break. Choose a shorter break or wait until it ends.`,
          details,
        );
      case "INVALID_DURATION":
        return breakError(
          res,
          400,
          "INVALID_DURATION",
          `Break must be between ${details.min} and ${details.max} minutes`,
          details,
        );
      case "ALREADY_ON_BREAK":
        return breakError(res, 400, "ALREADY_ON_BREAK", "You are already on a break");
      case "BREAK_OVERLAP":
        return breakError(
          res,
          409,
          "BREAK_OVERLAP",
          `You already have a break from ${details.startTime} to ${details.endTime}`,
          details,
        );
      case "BREAK_IN_PAST":
        return breakError(res, 400, "BREAK_IN_PAST", "Break cannot start in the past");
      case "BARBER_UNAVAILABLE":
        return breakError(res, 400, "BARBER_UNAVAILABLE", "You are marked unavailable or on leave at this time");
      case "NOT_WORKING_TODAY":
        return breakError(res, 400, "NOT_WORKING_TODAY", "You are not working today");
      case "OUTSIDE_WORKING_HOURS":
        return breakError(
          res,
          400,
          "OUTSIDE_WORKING_HOURS",
          `Break must be within your working hours (${details.startTime} to ${details.endTime})`,
          details,
        );
      case "BREAK_PAST_MIDNIGHT":
        return breakError(res, 400, "BREAK_PAST_MIDNIGHT", "Break cannot go past midnight");
      default:
        return breakError(res, 500, "SERVER_ERROR", "Internal server error");
    }
  }
};

export const GetActiveBreak = async (req, res) => {
  try {
    const result = await barberBreakService.getActiveBreak(req.user.id);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return breakError(res, 404, "PROFILE_NOT_FOUND", "Profile not found");
    return breakError(res, 500, "SERVER_ERROR", "Internal server error");
  }
};

export const EndBreak = async (req, res) => {
  try {
    const result = await barberBreakService.endBreak(req.user.id);
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return breakError(res, 404, "PROFILE_NOT_FOUND", "Profile not found");
    if (error.message === "NO_ACTIVE_BREAK")
      return breakError(res, 404, "NO_ACTIVE_BREAK", "You are not on a break");
    return breakError(res, 500, "SERVER_ERROR", "Internal server error");
  }
};

export const GetTodayBreaks = async (req, res) => {
  try {
    const data = await barberBreakService.getTodayBreaks(req.user.id);
    return res
      .status(200)
      .json({ success: true, message: "Breaks fetched successfully", data });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return breakError(res, 404, "PROFILE_NOT_FOUND", "Profile not found");
    return breakError(res, 500, "SERVER_ERROR", "Internal server error");
  }
};

export const CancelBreak = async (req, res) => {
  try {
    const result = await barberBreakService.cancelBreak(
      req.user.id,
      req.params.breakId,
    );
    return res
      .status(200)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    switch (error.message) {
      case "PROFILE_NOT_FOUND":
        return breakError(res, 404, "PROFILE_NOT_FOUND", "Profile not found");
      case "BREAK_NOT_FOUND":
        return breakError(res, 404, "BREAK_NOT_FOUND", "Break not found");
      case "BREAK_ALREADY_ENDED":
        return breakError(res, 400, "BREAK_ALREADY_ENDED", "This break is already over");
      default:
        return breakError(res, 500, "SERVER_ERROR", "Internal server error");
    }
  }
};

export const GetMyStatistics = async (req, res) => {
  try {
    const { period } = res.locals.validatedQuery || {};
    const data = await statisticsService.getBarberStatistics(
      req.user.id,
      period,
    );
    return res.status(200).json({
      success: true,
      message: "Statistics fetched successfully",
      data,
    });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "PROFILE_NOT_FOUND", message: "Barber profile not found" },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};
