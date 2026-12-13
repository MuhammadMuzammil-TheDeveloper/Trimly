import { ROLES } from "./role.js";

// Approval lifecycle of a salon owner registration request.
// PENDING  -> APPROVED  (by ADMIN)
// PENDING  -> REJECTED  (by ADMIN)
// APPROVED / REJECTED are final for the admin review flow.
export const SALON_APPROVAL_STATUS = Object.freeze({
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
});

export const ALL_SALON_APPROVAL_STATUSES = Object.values(SALON_APPROVAL_STATUS);

export const REJECTION_REASON_MAX_LENGTH = 500;

/**
 * Salon owners that existed before the approval workflow was introduced have
 * no `salonApproval.status` stored. They were already operating, so they are
 * treated as APPROVED ("grandfathered") everywhere in the system.
 */
export const resolveSalonApprovalStatus = (user) => {
  const status = user?.salonApproval?.status;
  if (!status) return SALON_APPROVAL_STATUS.APPROVED;
  return status;
};

/**
 * Initial approval data for a newly registered user.
 * Only SALON_OWNER registrations create a pending request.
 */
export const buildInitialSalonApproval = (roles = []) => {
  if (!Array.isArray(roles) || !roles.includes(ROLES.SALON_OWNER)) {
    return undefined;
  }

  return {
    status: SALON_APPROVAL_STATUS.PENDING,
    submittedAt: new Date(),
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: null,
  };
};
