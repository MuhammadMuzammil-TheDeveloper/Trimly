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

  // Each location is reviewed on its own (see BRANCH_APPROVAL_STATUS), so a new
  // owner account does not enter the owner review queue.
  return {
    status: "NOT_STARTED",
    submittedAt: null,
    reviewedBy: null,
    reviewedAt: null,
    rejectionReason: null,
  };
};

// ---------------------------------------------------------------------------
// Per-salon (branch) application review
// ---------------------------------------------------------------------------

// One decision per location, stored on the Branch itself.
// DRAFT -> PENDING -> APPROVED | REJECTED, REJECTED -> (edit) -> PENDING again.
export const BRANCH_APPROVAL_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
});

export const ALL_BRANCH_APPROVAL_STATUSES = Object.values(BRANCH_APPROVAL_STATUS);

// Statuses in which the owner may still change the application.
export const EDITABLE_BRANCH_STATUSES = Object.freeze([
  BRANCH_APPROVAL_STATUS.DRAFT,
  BRANCH_APPROVAL_STATUS.REJECTED,
]);

// Owner-level flag for owners who registered after per-salon review. They have
// not been reviewed at account level, and nothing waits for such a review.
export const OWNER_NOT_STARTED = "NOT_STARTED";

export const SALON_TYPES = Object.freeze(["MEN", "WOMEN", "UNISEX"]);
export const SALON_PHOTO_PURPOSES = Object.freeze(["STOREFRONT", "COVER", "GALLERY"]);
export const MAX_GALLERY_PHOTOS = 8;
export const MAX_AMENITIES = 20;
