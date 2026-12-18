import * as adminAuthService from "../services/admin/adminAuthService.js";
import * as salonRequestService from "../services/admin/salonRequestService.js";

const sendError = (res, status, code, message) =>
  res.status(status).json({ success: false, error: { code, message } });

const serverError = (res, error, context) => {
  console.error(`[Admin] ${context}:`, error?.message || error);
  return sendError(res, 500, "SERVER_ERROR", "Internal server error");
};

const handleRequestError = (res, error, context) => {
  switch (error.message) {
    case "INVALID_REQUEST_ID":
      return sendError(res, 400, "INVALID_REQUEST_ID", "Invalid salon request ID format");
    case "REQUEST_NOT_FOUND":
      return sendError(res, 404, "REQUEST_NOT_FOUND", "Salon request not found");
    case "REJECTION_REASON_REQUIRED":
      return sendError(res, 400, "VALIDATION_ERROR", "Rejection reason is required");
    case "ALREADY_APPROVED":
      return sendError(res, 409, "ALREADY_APPROVED", "This salon request has already been approved");
    case "ALREADY_REJECTED":
      return sendError(res, 409, "ALREADY_REJECTED", "This salon request has already been rejected");
    default:
      if (typeof error.message === "string" && error.message.startsWith("ALREADY_")) {
        return sendError(res, 409, error.message, "This owner request is not waiting for a decision");
      }
      if (error.name === "ValidationError") {
        return sendError(res, 400, "VALIDATION_ERROR", error.message);
      }
      return serverError(res, error, context);
  }
};

// ==========================================
// Auth
// ==========================================

export const AdminLogin = async (req, res) => {
  try {
    const result = await adminAuthService.loginAdmin(req.body, {
      ip: req.ip,
      userAgent: req.headers["user-agent"],
    });

    return res.status(200).json({
      success: true,
      message: "Admin login successful",
      data: result,
    });
  } catch (error) {
    if (error.message === "INVALID_CREDENTIALS") {
      return sendError(res, 401, "INVALID_CREDENTIALS", "Invalid email or password");
    }
    if (error.message === "NOT_ADMIN") {
      return sendError(res, 403, "ACCESS_DENIED", "This account does not have Super Admin access");
    }
    if (error.message === "IDENTIFIER_REQUIRED") {
      return sendError(res, 400, "VALIDATION_ERROR", "Email or phone is required");
    }
    return serverError(res, error, "login");
  }
};

export const AdminLogout = async (req, res) => {
  try {
    await adminAuthService.logoutAdmin(req.body.refreshToken);
    return res.status(200).json({
      success: true,
      message: "Logout successful",
    });
  } catch (error) {
    return serverError(res, error, "logout");
  }
};

export const GetAdminProfile = async (req, res) => {
  // Requires authenticate + ADMIN role middleware; used by the dashboard to
  // confirm a stored session is still valid.
  return res.status(200).json({
    success: true,
    data: { id: req.user.id, email: req.user.email },
  });
};

// ==========================================
// Dashboard
// ==========================================

export const GetDashboardStats = async (req, res) => {
  try {
    const stats = await salonRequestService.getSalonRequestStats();
    return res.status(200).json({ success: true, data: stats });
  } catch (error) {
    return serverError(res, error, "dashboard stats");
  }
};

// ==========================================
// Salon Requests
// ==========================================

export const GetSalonRequests = async (req, res) => {
  try {
    const query = res.locals.validatedQuery || req.query;
    const result = await salonRequestService.listSalonRequests(query);
    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    return handleRequestError(res, error, "list salon requests");
  }
};

export const GetSalonRequestDetails = async (req, res) => {
  try {
    const request = await salonRequestService.getSalonRequestDetails(req.params.id);
    return res.status(200).json({ success: true, data: request });
  } catch (error) {
    return handleRequestError(res, error, "salon request details");
  }
};

export const ApproveSalonRequest = async (req, res) => {
  try {
    const request = await salonRequestService.approveSalonRequest(req.params.id, req.user.id);
    return res.status(200).json({
      success: true,
      message: "Salon request approved successfully",
      data: request,
    });
  } catch (error) {
    return handleRequestError(res, error, "approve salon request");
  }
};

export const RejectSalonRequest = async (req, res) => {
  try {
    const request = await salonRequestService.rejectSalonRequest(
      req.params.id,
      req.user.id,
      req.body.reason,
    );
    return res.status(200).json({
      success: true,
      message: "Salon request rejected successfully",
      data: request,
    });
  } catch (error) {
    return handleRequestError(res, error, "reject salon request");
  }
};
