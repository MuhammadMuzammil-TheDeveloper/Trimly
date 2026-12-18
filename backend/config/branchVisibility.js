import { BRANCH_APPROVAL_STATUS } from "./salonApproval.js";

// Public discovery and new bookings only see APPROVED, non-deleted salons.
//
// ROLLOUT SWITCH (default off): while BRANCH_APPROVAL_LEGACY_MODE=allow-missing,
// a salon whose record has NO approvalStatus at all (created before per-salon
// review) is still treated as approved, so releasing this code cannot hide
// working salons before they were reconciled. A stored PENDING / REJECTED /
// DRAFT is never treated as approved. Run scripts/reconcileSalonApproval.js,
// then remove the variable to switch to strict filtering.
const allowMissingStatus = () =>
  process.env.BRANCH_APPROVAL_LEGACY_MODE === "allow-missing";

// MongoDB filter fragment for "approved".
export const approvedBranchFilter = () =>
  allowMissingStatus()
    ? {
        $or: [
          { approvalStatus: BRANCH_APPROVAL_STATUS.APPROVED },
          { approvalStatus: { $exists: false } },
          { approvalStatus: null },
        ],
      }
    : { approvalStatus: BRANCH_APPROVAL_STATUS.APPROVED };

// Same rule for an already loaded branch.
export const isBranchApproved = (branch) => {
  if (!branch) return false;
  if (branch.approvalStatus === BRANCH_APPROVAL_STATUS.APPROVED) return true;
  return allowMissingStatus() && !branch.approvalStatus;
};
