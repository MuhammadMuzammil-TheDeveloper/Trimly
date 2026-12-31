import * as scheduleRequestService from "../services/barber/barberScheduleRequestService.js";
import * as ownerSetScheduleService from "../services/owner/ownerSetScheduleService.js";
import * as ownerSalonBarberService from "../services/owner/ownerSalonBarberService.js";
import * as ownerSubstituteService from "../services/owner/ownerSubstituteService.js";
import * as statisticsService from "../services/statistics/statisticsService.js";

export const ReviewScheduleRequest = async (req, res) => {
  try {
    const { approvedDays, rejectedDays, branchId } = req.body;
    await ownerSalonBarberService.verifyBranchOwnership(req.user.id, branchId);
    const request = await scheduleRequestService.ownerReviewRequest(
      req.user.id,
      req.params.requestId,
      approvedDays,
      rejectedDays,
      branchId,
    );
    return res.status(200).json({
      success: true,
      message: "Request reviewed successfully",
      data: request,
    });
  } catch (error) {
    if (error.message === "REQUEST_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Request not found" });
    if (error.message === "ALREADY_REVIEWED")
      return res
        .status(400)
        .json({ success: false, message: "Request is already reviewed" });
    if (error.message === "BRANCH_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: { code: "BRANCH_NOT_FOUND", message: "No salon found" },
      });
    if (error.message === "UNAUTHORIZED")
      return res.status(403).json({
        success: false,
        error: { code: "UNAUTHORIZED", message: "This request does not belong to your salon" },
      });
    if (error.message === "BRANCH_NOT_APPROVED")
      return res.status(403).json({
        success: false,
        error: { code: "BRANCH_NOT_APPROVED", message: "This salon is not approved yet" },
      });
    if (error.message === "INVALID_DAYS")
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_DAYS", message: "Choose only days of this request, each approved or rejected once" },
      });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const GetScheduleRequests = async (req, res) => {
  try {
    const data = await ownerSalonBarberService.listPendingScheduleRequests(
      req.user.id,
      res.locals.validatedQuery.branchId,
    );
    return res.status(200).json({
      success: true,
      message: "Schedule requests fetched successfully",
      data,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: { code: "BRANCH_NOT_FOUND", message: "No salon found" },
      });
    if (error.message === "UNAUTHORIZED")
      return res.status(403).json({
        success: false,
        error: { code: "UNAUTHORIZED", message: "This salon does not belong to you" },
      });
    if (error.message === "BRANCH_NOT_APPROVED")
      return res.status(403).json({
        success: false,
        error: { code: "BRANCH_NOT_APPROVED", message: "This salon is not approved yet" },
      });
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetBarberSchedule = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId } = req.query; // GET Request: branchId in query
    const { barberProfileId } = req.params;

    // Assuming ownerSetScheduleService will be updated to accept branchId
    const schedule = await ownerSetScheduleService.getScheduleByOwner(
      ownerId,
      branchId,
      barberProfileId,
    );
    return res.status(200).json({ success: true, data: schedule });
  } catch (error) {
    if (error.message === "UNAUTHORIZED")
      return res.status(403).json({
        success: false,
        message: "Barber does not belong to your salon",
      });
    if (error.message === "NOT_FOUND")
      return res.status(404).json({
        success: false,
        message: "Barber not found",
        error: { code: "BARBER_NOT_FOUND", message: "Barber not found" },
      });
    if (error.message === "BRANCH_NOT_APPROVED")
      return res.status(403).json({
        success: false,
        message: "Your salon is not approved yet",
        error: { code: "BRANCH_NOT_APPROVED", message: "Your salon is not approved yet" },
      });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const SetBarberSchedule = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { barberProfileId } = req.params;
    const { branchId, schedule } = req.body; // POST Request: branchId in body

    // Assuming ownerSetScheduleService will be updated to accept branchId
    const result = await ownerSetScheduleService.setBarberScheduleByOwner(
      ownerId,
      branchId,
      barberProfileId,
      schedule,
    );
    return res.status(200).json({
      success: true,
      message: "Schedule set successfully",
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_APPROVED") {
      return res.status(403).json({
        success: false,
        error: { code: "BRANCH_NOT_APPROVED", message: "This salon is not approved yet" },
      });
    }
    if (error.message === "UNAUTHORIZED")
      return res.status(403).json({
        success: false,
        message: "Barber does not belong to your salon",
      });
    if (error.message === "INVALID_SCHEDULE")
      return res
        .status(400)
        .json({ success: false, message: "Invalid schedule data" });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const AddBarber = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId, phoneNumber } = req.body;

    const profile = await ownerSalonBarberService.addBarberToSalon(
      ownerId,
      branchId,
      phoneNumber,
    );

    return res.status(201).json({
      success: true,
      message: "Barber added to salon successfully",
      data: profile,
    });
  } catch (error) {
    const errorMap = {
      BRANCH_NOT_FOUND: [404, "Salon not found for this owner"],
      UNAUTHORIZED: [403, "You do not own this salon"],
      USER_NOT_FOUND: [404, "No user found with this phone number"],
      USER_NOT_BARBER: [400, "This user is not registered as a Barber"],
      ALREADY_IN_SALON: [409, "This barber is already working at a salon"],
    };
    const mapped = errorMap[error.message];
    if (mapped) {
      return res.status(mapped[0]).json({
        success: false,
        error: { code: error.message, message: mapped[1] },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "INTERNAL_SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const EnableBarberMode = async (req, res) => {
  try {
    const data = await ownerSalonBarberService.enableOwnerAsBarber(req.user.id, req.body.branchId);
    return res.status(200).json({
      success: true,
      message: "You can now work as a barber in this salon",
      data,
    });
  } catch (error) {
    const errorMap = {
      BRANCH_NOT_FOUND: [404, "Salon not found for this owner"],
      UNAUTHORIZED: [403, "You do not own this salon"],
      BRANCH_NOT_APPROVED: [403, "This salon is not approved yet"],
      USER_NOT_FOUND: [404, "User not found"],
      ALREADY_IN_SALON: [409, "You already work as a barber in another salon"],
    };
    const mapped = errorMap[error.message];
    if (mapped) {
      return res.status(mapped[0]).json({
        success: false,
        error: { code: error.message, message: mapped[1] },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "INTERNAL_SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const RemoveBarber = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { barberProfileId } = req.params;
    const { branchId, reason } = req.body; // branchId add kiya

    const profile = await ownerSalonBarberService.removeBarberFromSalon(
      ownerId,
      branchId,
      barberProfileId,
      reason,
    );

    return res.status(200).json({
      success: true,
      message: "Barber removed from salon successfully",
      data: profile,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Salon not found" });
    if (error.message === "PROFILE_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Barber profile not found" });
    if (error.message === "UNAUTHORIZED")
      return res.status(403).json({
        success: false,
        message: "This barber does not belong to your salon",
      });
    if (error.message === "BARBER_HAS_UPCOMING_BOOKINGS")
      return res.status(409).json({
        success: false,
        message:
          "This barber has upcoming bookings. Assign a substitute barber or cancel them first.",
        error: {
          code: "BARBER_HAS_UPCOMING_BOOKINGS",
          message:
            "This barber has upcoming bookings. Assign a substitute barber or cancel them first.",
          details: error.details,
        },
      });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
  }
};

export const GetBarbersList = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId, ...query } = req.query; // branchId nikal liya

    const result = await ownerSalonBarberService.getBarbersList(
      ownerId,
      branchId,
      query,
    );

    return res.status(200).json({
      success: true,
      message: "Staff fetched successfully",
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "BRANCH_NOT_FOUND",
          message: "No salon found for this owner",
        },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This salon does not belong to you",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetBarberDetail = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId } = req.query; // branchId nikal liya
    const { barberProfileId } = req.params;

    const result = await ownerSalonBarberService.getBarberDetail(
      ownerId,
      branchId,
      barberProfileId,
    );

    return res.status(200).json({
      success: true,
      message: "Staff details fetched successfully",
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "BRANCH_NOT_FOUND",
          message: "No salon found for this owner",
        },
      });
    }
    if (error.message === "BARBER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "BARBER_NOT_FOUND", message: "Barber not found" },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This barber does not belong to your salon",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetBarberBookings = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId, ...query } = req.query; // branchId nikal liya
    const { barberProfileId } = req.params;

    const result = await ownerSalonBarberService.getBarberBookings(
      ownerId,
      branchId,
      barberProfileId,
      query,
    );

    return res.status(200).json({
      success: true,
      message: "Barber bookings fetched successfully",
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "BRANCH_NOT_FOUND",
          message: "No salon found for this owner",
        },
      });
    }
    if (error.message === "BARBER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "BARBER_NOT_FOUND", message: "Barber not found" },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This barber does not belong to your salon",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const OwnerEditBarberSchedule = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { barberProfileId } = req.params;
    const { branchId, schedule } = req.body; // branchId body se liya

    const result = await ownerSalonBarberService.ownerEditBarberSchedule(
      ownerId,
      branchId,
      barberProfileId,
      schedule,
    );

    return res.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_APPROVED") {
      return res.status(403).json({
        success: false,
        error: { code: "BRANCH_NOT_APPROVED", message: "This salon is not approved yet" },
      });
    }
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "BRANCH_NOT_FOUND",
          message: "No salon found for this owner",
        },
      });
    }
    if (error.message === "BARBER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "BARBER_NOT_FOUND", message: "Barber not found" },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This barber does not belong to your salon",
        },
      });
    }
    if (error.message === "ACTIVE_REQUEST_EXISTS") {
      return res.status(409).json({
        success: false,
        error: {
          code: "ACTIVE_REQUEST_EXISTS",
          message:
            "A schedule change is already pending for this barber. Wait for it to apply or expire before creating a new one.",
        },
      });
    }
    if (
      error.message === "STATUS_NOT_FOUND_APPROVED_DAY" ||
      error.message === "STATUS_NOT_FOUND_FULLY_APPROVED"
    ) {
      return res.status(500).json({
        success: false,
        error: {
          code: "STATUS_CONFIG_ERROR",
          message: "Required statuses missing in DB. Run status seeder.",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetServicesList = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId, ...query } = req.query; // branchId nikal liya

    const result = await ownerSalonBarberService.getServicesList(
      ownerId,
      branchId,
      query,
    );

    return res.status(200).json({
      success: true,
      message: "Services fetched successfully",
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "BRANCH_NOT_FOUND",
          message: "No salon found for this owner",
        },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This salon does not belong to you",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const CreateService = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId, ...payload } = req.body; // branchId nikal liya

    const result = await ownerSalonBarberService.createService(
      ownerId,
      branchId,
      payload,
    );

    return res.status(201).json({
      success: true,
      message: "Service created successfully",
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "BRANCH_NOT_FOUND",
          message: "No salon found for this owner",
        },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This salon does not belong to you",
        },
      });
    }
    if (error.message === "INVALID_CATEGORY") {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_CATEGORY",
          message: "Category does not belong to your salon",
        },
      });
    }
    if (error.message === "SERVICE_EXISTS") {
      return res.status(409).json({
        success: false,
        error: {
          code: "SERVICE_EXISTS",
          message: "A service with this name already exists in your salon",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetCategories = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId } = req.query;

    const categories = await ownerSalonBarberService.getCategoriesByBranch(
      ownerId,
      branchId,
    );

    return res.status(200).json({
      success: true,
      message: "Categories fetched successfully",
      data: categories,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "BRANCH_NOT_FOUND", message: "No salon found" },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This salon does not belong to you",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const UpdateService = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { serviceId } = req.params;
    const { branchId, ...payload } = req.body; // branchId nikal liya

    const result = await ownerSalonBarberService.updateService(
      ownerId,
      branchId,
      serviceId,
      payload,
    );

    return res.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: { code: "BRANCH_NOT_FOUND", message: "No salon found" },
      });
    if (error.message === "UNAUTHORIZED")
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This salon does not belong to you",
        },
      });
    if (error.message === "SERVICE_NOT_FOUND")
      return res.status(404).json({
        success: false,
        error: { code: "SERVICE_NOT_FOUND", message: "Service not found" },
      });
    if (error.message === "INVALID_CATEGORY")
      return res.status(400).json({
        success: false,
        error: { code: "INVALID_CATEGORY", message: "Invalid category" },
      });
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const DeleteService = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId } = req.query; // branchId query se liya
    const { serviceId } = req.params;

    const result = await ownerSalonBarberService.deleteService(
      ownerId,
      branchId,
      serviceId,
    );

    return res.status(200).json({
      success: true,
      message: result.message,
      data: { serviceId: result.serviceId },
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "BRANCH_NOT_FOUND", message: "No salon found" },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This salon does not belong to you",
        },
      });
    }
    if (error.message === "SERVICE_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "SERVICE_NOT_FOUND",
          message: "Service not found or already deleted",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetServicePriceHistory = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId, ...query } = req.query; // branchId nikal liya
    const { serviceId } = req.params;

    const result = await ownerSalonBarberService.getServicePriceHistory(
      ownerId,
      branchId,
      serviceId,
      query,
    );

    return res.status(200).json({
      success: true,
      message: "Service price history fetched successfully",
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "BRANCH_NOT_FOUND", message: "No salon found" },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This salon does not belong to you",
        },
      });
    }
    if (error.message === "SERVICE_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "SERVICE_NOT_FOUND",
          message: "Service not found or deleted",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const SetBarberAvailability = async (req, res) => {
  try {
    const data = await ownerSalonBarberService.setBarberAvailability(
      req.user.id,
      req.body.branchId,
      req.params.barberProfileId,
      req.body.isAvailable,
    );
    return res.status(200).json({
      success: true,
      message: data.isAvailable ? "Barber is available for bookings" : "Barber is not taking new bookings",
      data,
    });
  } catch (error) {
    const errorMap = {
      BRANCH_NOT_FOUND: [404, "Salon not found for this owner"],
      UNAUTHORIZED: [403, "This barber is not in your salon"],
      BRANCH_NOT_APPROVED: [403, "This salon is not approved yet"],
      BARBER_NOT_FOUND: [404, "Barber not found"],
    };
    const mapped = errorMap[error.message];
    if (mapped) {
      return res.status(mapped[0]).json({
        success: false,
        error: { code: error.message, message: mapped[1] },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "INTERNAL_SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const SetBarberUnavailability = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { barberProfileId } = req.params;
    const { branchId, ...payload } = req.body; // branchId nikal liya

    const result = await ownerSalonBarberService.setBarberUnavailability(
      ownerId,
      branchId,
      barberProfileId,
      payload,
    );

    return res.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    if (error.message === "BRANCH_NOT_APPROVED") {
      return res.status(403).json({
        success: false,
        error: { code: "BRANCH_NOT_APPROVED", message: "This salon is not approved yet" },
      });
    }
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: {
          code: "BRANCH_NOT_FOUND",
          message: "No salon found for this owner",
        },
      });
    }
    if (error.message === "BARBER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "BARBER_NOT_FOUND", message: "Barber not found" },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "This barber does not belong to your salon",
        },
      });
    }
    if (error.message === "UNAVAILABILITY_IN_PAST") {
      return res.status(400).json({
        success: false,
        error: {
          code: error.message,
          message: "The unavailability cannot start in the past",
        },
      });
    }
    if (
      error.message === "INVALID_DATE" ||
      error.message === "INVALID_DATE_RANGE"
    ) {
      return res.status(400).json({
        success: false,
        error: {
          code: error.message,
          message: "Invalid unavailability date range",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

// Maps the substitute and owner-cancel service errors to the response.
const SUBSTITUTE_ERRORS = {
  BRANCH_NOT_FOUND: [404, "No salon found for this owner"],
  BOOKING_NOT_FOUND: [404, "Booking not found in your salon"],
  SUBSTITUTE_BARBER_NOT_FOUND: [404, "Substitute barber not found"],
  BARBER_NOT_FOUND: [404, "Barber not found"],
  UNAUTHORIZED: [403, "This barber does not belong to your salon"],
  INVALID_STATE: [409, "This booking can no longer be changed"],
  ALREADY_STARTED: [409, "The appointment has already started"],
  BRANCH_NOT_APPROVED: [403, "This salon is not approved yet"],
  SAME_BARBER: [409, "The booking is already with this barber"],
  SUBSTITUTE_BARBER_UNAVAILABLE: [409, "This barber cannot take the booking"],
  SUBSTITUTE_SLOT_CONFLICT: [409, "This barber already has a booking at that time"],
};

const substituteFailure = (res, error) => {
  const known = SUBSTITUTE_ERRORS[error.message];
  if (!known) {
    console.error("Substitute error:", error);
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
  return res.status(known[0]).json({
    success: false,
    error: {
      code: error.message,
      message: error.humanMessage ?? known[1],
      ...(error.details && { details: error.details }),
    },
  });
};

export const SubstituteBarberBooking = async (req, res) => {
  try {
    const { branchId, ...payload } = req.body;
    const result = await ownerSubstituteService.substituteBarberBooking(
      req.user.id,
      branchId,
      payload,
    );
    return res.status(200).json({ success: true, message: result.message, data: result });
  } catch (error) {
    return substituteFailure(res, error);
  }
};

export const GetBookingsNeedingSubstitute = async (req, res) => {
  try {
    const { branchId, barberProfileId } = req.query;
    const result = await ownerSubstituteService.listBookingsNeedingSubstitute(
      req.user.id,
      branchId,
      { barberProfileId },
    );
    return res.status(200).json({
      success: true,
      message: "Bookings that need a substitute barber",
      data: result,
    });
  } catch (error) {
    return substituteFailure(res, error);
  }
};

export const GetSubstituteOptions = async (req, res) => {
  try {
    const result = await ownerSubstituteService.getSubstituteOptions(
      req.user.id,
      req.query.branchId,
      req.params.bookingId,
    );
    return res.status(200).json({
      success: true,
      message: "Barbers who can take this booking",
      data: result,
    });
  } catch (error) {
    return substituteFailure(res, error);
  }
};

export const OwnerCancelBooking = async (req, res) => {
  try {
    const { branchId, reason } = req.body;
    const result = await ownerSubstituteService.ownerCancelBooking(
      req.user.id,
      branchId,
      { bookingId: req.params.bookingId, reason },
    );
    return res.status(200).json({ success: true, message: result.message, data: result });
  } catch (error) {
    return substituteFailure(res, error);
  }
};

export const UpdateSalonPolicy = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId } = req.params;

    const result = await ownerSalonBarberService.updateSalonPolicy(
      ownerId,
      branchId,
      req.body,
    );

    return res.status(200).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    if (error.message === "INVALID_BREAK_POLICY") {
      return res.status(400).json({
        success: false,
        error: {
          code: "INVALID_BREAK_POLICY",
          message:
            "Minimum break cannot be more than 60 minutes or more than the daily limit",
        },
      });
    }
    if (error.message === "BRANCH_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        error: { code: "BRANCH_NOT_FOUND", message: "Salon not found" },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: { code: "FORBIDDEN", message: "You do not own this salon" },
      });
    }
    if (error.message === "BRANCH_NOT_APPROVED") {
      return res.status(403).json({
        success: false,
        error: { code: "BRANCH_NOT_APPROVED", message: "This salon is not approved yet" },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const GetOwnerSalons = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const result = await ownerSalonBarberService.getOwnerSalons(ownerId);

    return res.status(200).json({
      success: true,
      message: "Salons fetched successfully",
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

// Maps statistics service errors to the standard error envelope
const sendStatisticsError = (res, error) => {
  const map = {
    BRANCH_NOT_FOUND: [404, "BRANCH_NOT_FOUND", "No salon found for this branch"],
    BARBER_NOT_FOUND: [404, "BARBER_NOT_FOUND", "Barber not found"],
    UNAUTHORIZED: [403, "FORBIDDEN", "You do not have access to this salon or barber"],
    BRANCH_NOT_APPROVED: [403, "BRANCH_NOT_APPROVED", "This salon is not approved yet"],
  };
  const [status, code, message] = map[error.message] || [
    500,
    "SERVER_ERROR",
    "Internal server error",
  ];
  return res.status(status).json({ success: false, error: { code, message } });
};

export const GetSalonStatistics = async (req, res) => {
  try {
    const { branchId, period } = res.locals.validatedQuery;
    const data = await statisticsService.getSalonStatistics(
      req.user.id,
      branchId,
      period,
    );
    return res.status(200).json({
      success: true,
      message: "Salon statistics fetched successfully",
      data,
    });
  } catch (error) {
    return sendStatisticsError(res, error);
  }
};

export const GetBarberStatistics = async (req, res) => {
  try {
    const { branchId, period } = res.locals.validatedQuery;
    const data = await statisticsService.getOwnerBarberStatistics(
      req.user.id,
      branchId,
      req.params.barberProfileId,
      period,
    );
    return res.status(200).json({
      success: true,
      message: "Barber statistics fetched successfully",
      data,
    });
  } catch (error) {
    return sendStatisticsError(res, error);
  }
};
