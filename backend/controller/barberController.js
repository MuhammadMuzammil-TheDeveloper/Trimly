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
      return res
        .status(404)
        .json({ success: false, message: "Profile not found" });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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

export const TakeBreak = async (req, res) => {
  try {
    const result = await barberBreakService.takeBreak(req.user.id, req.body);
    return res
      .status(201)
      .json({ success: true, message: result.message, data: result });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Profile not found" });
    if (error.message === "BREAK_LIMIT_EXCEEDED")
      return res
        .status(400)
        .json({ success: false, message: "Daily break limit exceeded" });
    if (error.message === "ACTIVE_BOOKING_EXISTS")
      return res
        .status(400)
        .json({
          success: false,
          message: "Cannot take break during active booking",
        });
    const messages = {
      INVALID_DURATION: "Break must be between 5 and 60 minutes",
      ALREADY_ON_BREAK: "You are already on a break",
      BREAK_PAST_MIDNIGHT: "Break cannot go past midnight",
    };
    if (messages[error.message]) {
      return res.status(400).json({ success: false, message: messages[error.message] });
    }
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const GetActiveBreak = async (req, res) => {
  try {
    const result = await barberBreakService.getActiveBreak(req.user.id);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error.message === "PROFILE_NOT_FOUND")
      return res.status(404).json({ success: false, message: "Profile not found" });
    return res.status(500).json({ success: false, message: "Internal server error" });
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
