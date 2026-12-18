import * as userRepository from "../repository/userRepository.js";
import {
  SALON_APPROVAL_STATUS,
  resolveSalonApprovalStatus,
} from "../config/salonApproval.js";

/**
 * LEGACY owner-level guard. No longer mounted on the owner routes: a new owner
 * needs no account-level approval, and operational routes check the approval
 * of the exact salon instead (middleware/requireOperatingBranch.js).
 * Kept for compatibility. It used to require approval of the owner's
 * registration request. Must run after `authenticate` and
 * `requiredRoles(ROLES.SALON_OWNER)`.
 * Owners registered before the approval workflow are treated as APPROVED.
 */
export const requireApprovedSalonOwner = async (req, res, next) => {
  try {
    const user = await userRepository.findByIdSelect(req.user.id, "salonApproval deletedAt");

    if (!user || user.deletedAt) {
      return res.status(403).json({
        success: false,
        error: { code: "USER_NOT_FOUND", message: "User account disabled or not found" },
      });
    }

    const status = resolveSalonApprovalStatus(user);

    if (status === SALON_APPROVAL_STATUS.PENDING) {
      return res.status(403).json({
        success: false,
        error: {
          code: "SALON_APPROVAL_PENDING",
          message: "Your salon registration is pending admin approval.",
        },
      });
    }

    if (status === SALON_APPROVAL_STATUS.REJECTED) {
      return res.status(403).json({
        success: false,
        error: {
          code: "SALON_REQUEST_REJECTED",
          message: "Your salon registration request was rejected.",
          reason: user.salonApproval?.rejectionReason || null,
        },
      });
    }

    next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error during salon approval check" },
    });
  }
};
