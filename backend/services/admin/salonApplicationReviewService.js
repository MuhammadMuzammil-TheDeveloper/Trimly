import * as applicationRepository from "../../repository/salonApplicationRepository.js";
import * as userRepository from "../../repository/userRepository.js";
import { BRANCH_APPROVAL_STATUS } from "../../config/salonApproval.js";
import { ApplicationError } from "../../utils/applicationError.js";
import {
  maskCnic,
  missingFieldsOf,
  readPhotoOf,
} from "../owner/salonApplicationService.js";

const { PENDING, APPROVED, REJECTED } = BRANCH_APPROVAL_STATUS;

const fail = (status, code, message, details) => {
  throw new ApplicationError(status, code, message, details);
};

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const coordinatesOf = (branch) =>
  branch.location?.coordinates?.length === 2
    ? { longitude: branch.location.coordinates[0], latitude: branch.location.coordinates[1] }
    : null;

// The queue shows the CNIC masked; only the review detail shows it in full.
const summaryOf = (branch) => ({
  _id: branch._id,
  approvalStatus: branch.approvalStatus,
  revision: branch.revision,
  name: branch.name,
  area: branch.area,
  city: branch.city,
  submittedAt: branch.submittedAt,
  reviewedAt: branch.reviewedAt ?? null,
  owner: {
    _id: branch.ownerId?._id ?? branch.ownerId,
    name: branch.ownerId?.name ?? null,
    phone: branch.ownerId?.phone ?? null,
    cnic: maskCnic(branch.ownerId?.cnic),
  },
});

export const listApplications = async ({ status = PENDING, search, page = 1, limit = 20 }) => {
  const text = (search || "").trim();
  const regex = text ? new RegExp(escapeRegex(text), "i") : null;
  const ownerIds = regex ? await userRepository.findOwnerIdsByText(regex) : [];
  const skip = (page - 1) * limit;

  // Filtering happens in the query, before counting and paging.
  const { items, total } = await applicationRepository.listForAdmin({
    status,
    ownerIds,
    regex,
    skip,
    limit,
  });

  return {
    applications: items.map(summaryOf),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasNextPage: skip + items.length < total,
      hasPrevPage: page > 1,
    },
  };
};

export const getApplicationDetail = async (id) => {
  const branch = await applicationRepository.findForAdmin(id);
  if (!branch) fail(404, "APPLICATION_NOT_FOUND", "Salon application not found");

  const owner = branch.ownerId || {};
  return {
    ...summaryOf(branch),
    owner: {
      _id: owner._id,
      name: owner.name ?? null,
      email: owner.email ?? null,
      phone: owner.phone ?? null,
      cnic: owner.cnic ?? null, // full number, for manual verification only
      isPhoneVerified: Boolean(owner.isVerified),
      registeredAt: owner.createdAt ?? null,
    },
    address: branch.address,
    businessPhone: branch.businessPhone ?? null,
    salonType: branch.salonType ?? null,
    description: branch.description ?? null,
    amenities: branch.amenities ?? [],
    location: branch.location ?? null,
    coordinates: coordinatesOf(branch),
    openingHours: branch.openingHours ?? [],
    policy: branch.policy ?? null,
    submittedRevision: branch.submittedRevision ?? null,
    missingFields: missingFieldsOf(branch, owner),
    photos: (branch.photos || []).map((p) => ({
      assetId: p._id,
      purpose: p.purpose,
      isPrivate: Boolean(p.isPrivate),
      uploadedAt: p.uploadedAt,
      // Opened through the protected route, never by a public address.
      contentPath: `/api/admin/salon-applications/${branch._id}/photos/${p._id}/content`,
    })),
    rejectionReason: branch.rejectionReason ?? null,
    reviewedBy: branch.reviewedBy
      ? { _id: branch.reviewedBy._id, name: branch.reviewedBy.name }
      : null,
    reviewHistory: (branch.reviewHistory || []).map((h) => ({
      revision: h.revision,
      decision: h.decision,
      reason: h.reason ?? null,
      reviewedAt: h.reviewedAt,
      reviewedBy: h.reviewedBy ? { _id: h.reviewedBy._id, name: h.reviewedBy.name } : null,
    })),
  };
};

const decide = async (adminId, id, revision, decision) => {
  const current = await applicationRepository.findForAdmin(id);
  if (!current) fail(404, "APPLICATION_NOT_FOUND", "Salon application not found");

  // An admin who also owns salons can never review their own.
  const ownerId = current.ownerId?._id ?? current.ownerId;
  if (String(ownerId) === String(adminId)) {
    fail(403, "SELF_APPROVAL_FORBIDDEN", "You cannot review your own salon application");
  }

  const decided = await applicationRepository.decideIfCurrent(id, revision, adminId, {
    ...decision,
    reviewedAt: new Date(),
  });

  if (!decided) {
    // Say why, from the state that is stored now.
    const latest = await applicationRepository.findForAdmin(id);
    if (!latest) fail(404, "APPLICATION_NOT_FOUND", "Salon application not found");
    if (latest.approvalStatus !== PENDING) {
      fail(409, "INVALID_STATE", `This application is already ${latest.approvalStatus}`, {
        approvalStatus: latest.approvalStatus,
      });
    }
    fail(409, "STALE_REVISION", "The application changed since you opened it. Reload it.", {
      currentRevision: latest.revision,
    });
  }

  if (decision.status === APPROVED) {
    // The owner-level flag follows the first approved salon.
    await userRepository.markOwnerApprovedByBranch(ownerId, adminId);
  }
  return getApplicationDetail(id);
};

export const approveApplication = (adminId, id, revision) =>
  decide(adminId, id, revision, { status: APPROVED });

export const rejectApplication = (adminId, id, revision, reason) => {
  const trimmed = (reason || "").trim();
  if (!trimmed) fail(400, "VALIDATION_ERROR", "A rejection reason is required");
  return decide(adminId, id, revision, { status: REJECTED, reason: trimmed });
};

export const readApplicationPhoto = async (id, assetId) => {
  const branch = await applicationRepository.findForAdmin(id);
  if (!branch) fail(404, "APPLICATION_NOT_FOUND", "Salon application not found");
  return readPhotoOf(branch, assetId);
};

export const getApplicationCounts = async () => {
  const counts = await applicationRepository.countByStatus();
  return {
    draft: counts.DRAFT || 0,
    pending: counts.PENDING || 0,
    approved: counts.APPROVED || 0,
    rejected: counts.REJECTED || 0,
  };
};
