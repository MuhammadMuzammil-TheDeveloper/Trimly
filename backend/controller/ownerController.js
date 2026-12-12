import * as scheduleRequestService from "../services/barber/barberScheduleRequestService.js";
import * as ownerSetScheduleService from "../services/owner/ownerSetScheduleService.js";
import * as ownerSalonBarberService from "../services/owner/ownerSalonBarberService.js";

export const ReviewScheduleRequest = async (req, res) => {
  try {
    const { approvedDays, rejectedDays } = req.body;
    const request = await scheduleRequestService.ownerReviewRequest(
      req.user.id,
      req.params.requestId,
      approvedDays,
      rejectedDays,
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
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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
  console.log("========== ADD BARBER API HIT ==========");
  console.log("Authenticated user:", req.user);
  console.log("Request body:", req.body);

  try {
    const ownerId = req.user.id;
    console.log("[AddBarber] Authenticated user:", {
      id: req.user.id,
      email: req.user.email,
    });

    const { branchId, phoneNumber } = req.body; // branchId add kiya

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
    if (error.message === "BRANCH_NOT_FOUND")
      return res
        .status(404)
        .json({ success: false, message: "Salon not found for this owner" });
    if (error.message === "USER_NOT_FOUND")
      return res.status(404).json({
        success: false,
        message: "No user found with this phone number",
      });
    if (error.message === "USER_NOT_BARBER")
      return res.status(400).json({
        success: false,
        message: "This user is not registered as a Barber",
      });
    if (error.message === "ALREADY_IN_SALON")
      return res.status(409).json({
        success: false,
        message: "This barber is already working at a salon",
      });
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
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

export const SubstituteBarberBooking = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const { branchId, ...payload } = req.body; // branchId nikal liya

    const result = await ownerSalonBarberService.substituteBarberBooking(
      ownerId,
      branchId,
      payload,
    );

    return res.status(200).json({
      success: true,
      message: result.message,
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
    if (
      error.message === "BOOKING_NOT_FOUND" ||
      error.message === "SUBSTITUTE_BARBER_NOT_FOUND"
    ) {
      return res.status(404).json({
        success: false,
        error: {
          code: error.message,
          message: "Booking or substitute barber not found",
        },
      });
    }
    if (error.message === "UNAUTHORIZED") {
      return res.status(403).json({
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Substitute barber does not belong to your salon",
        },
      });
    }
    if (
      error.message === "SAME_BARBER" ||
      error.message === "SUBSTITUTE_BARBER_UNAVAILABLE" ||
      error.message === "SUBSTITUTE_SLOT_CONFLICT"
    ) {
      return res.status(409).json({
        success: false,
        error: {
          code: error.message,
          message: "Cannot assign booking to this barber",
        },
      });
    }
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export const RegisterSalon = async (req, res) => {
  try {
    const ownerId = req.user.id;
    const result = await ownerSalonBarberService.registerSalon(
      ownerId,
      req.body,
    );

    return res.status(201).json({
      success: true,
      message: result.message,
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: {
        code: "SERVER_ERROR",
        message: error.message || "Internal server error",
      },
    });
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