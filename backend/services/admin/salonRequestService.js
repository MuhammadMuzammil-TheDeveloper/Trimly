import * as userRepository from "../../repository/userRepository.js";
import * as branchRepository from "../../repository/branchRepository.js";
import { ROLES } from "../../config/role.js";
import { getApplicationCounts } from "./salonApplicationReviewService.js";
import {
  SALON_APPROVAL_STATUS,
  resolveSalonApprovalStatus,
} from "../../config/salonApproval.js";

// ==========================================
// Helpers
// ==========================================

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const baseSalonOwnerFilter = () => ({
  roles: ROLES.SALON_OWNER,
  deletedAt: null,
});

// Owners created before the approval workflow have no stored status and are
// treated as APPROVED, so APPROVED also matches a missing/null status.
const statusCondition = (status) => {
  if (status === SALON_APPROVAL_STATUS.APPROVED) {
    return { "salonApproval.status": { $in: [SALON_APPROVAL_STATUS.APPROVED, null] } };
  }
  return { "salonApproval.status": status };
};

const assertValidObjectId = (id) => {
  if (typeof id !== "string" || !/^[0-9a-fA-F]{24}$/.test(id)) {
    throw new Error("INVALID_REQUEST_ID");
  }
};

const formatOwner = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  cnic: user.cnic || null,
  profilePhoto: user.profilePhoto || null,
  isVerified: Boolean(user.isVerified),
  roles: user.roles,
  registeredAt: user.createdAt,
});

const formatApproval = (user) => {
  const approval = user.salonApproval || {};
  const reviewer =
    approval.reviewedBy && typeof approval.reviewedBy === "object" && approval.reviewedBy.name
      ? {
          id: approval.reviewedBy._id,
          name: approval.reviewedBy.name,
          email: approval.reviewedBy.email,
        }
      : approval.reviewedBy
        ? { id: approval.reviewedBy }
        : null;

  return {
    status: resolveSalonApprovalStatus(user),
    // true for owners that existed before the approval workflow
    isLegacy: !approval.status,
    submittedAt: approval.submittedAt || user.createdAt,
    reviewedAt: approval.reviewedAt || null,
    reviewedBy: reviewer,
    rejectionReason: approval.rejectionReason || null,
  };
};

const formatBranch = (branch) => ({
  id: branch._id,
  name: branch.name,
  address: branch.address,
  area: branch.area,
  city: branch.city,
  coordinates:
    branch.location?.coordinates?.length === 2
      ? {
          longitude: branch.location.coordinates[0],
          latitude: branch.location.coordinates[1],
        }
      : null,
  openingHours: (branch.openingHours || []).map((h) => ({
    dayOfWeek: h.dayOfWeek,
    openTime: h.openTime || null,
    closeTime: h.closeTime || null,
    isClosed: Boolean(h.isClosed),
  })),
  isOpen: Boolean(branch.isOpen),
  avgRating: branch.avgRating ?? 0,
  ratingCount: branch.ratingCount ?? 0,
  createdAt: branch.createdAt,
});

const groupBranchesByOwner = (branches) => {
  const map = new Map();
  for (const branch of branches) {
    const key = String(branch.ownerId);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(branch);
  }
  return map;
};

// ==========================================
// List
// ==========================================

export const listSalonRequests = async ({ page = 1, limit = 10, status, search }) => {
  const conditions = [baseSalonOwnerFilter()];

  if (status && status !== "ALL") {
    conditions.push(statusCondition(status));
  }

  const searchText = (search || "").trim();
  if (searchText) {
    const regex = new RegExp(escapeRegex(searchText), "i");
    const ownerIdsFromBranches = await branchRepository.findOwnerIdsByBranchText(regex);

    conditions.push({
      $or: [
        { name: regex },
        { email: regex },
        { phone: regex },
        { cnic: regex },
        { _id: { $in: ownerIdsFromBranches } },
      ],
    });
  }

  const filter = conditions.length === 1 ? conditions[0] : { $and: conditions };
  const skip = (page - 1) * limit;

  const [owners, total] = await Promise.all([
    userRepository.findSalonOwnerRequests(filter, { skip, limit }),
    userRepository.countSalonOwnerRequests(filter),
  ]);

  const branches = owners.length
    ? await branchRepository.findBranchesByOwnerIds(owners.map((o) => o._id))
    : [];
  const branchesByOwner = groupBranchesByOwner(branches);

  const requests = owners.map((owner) => {
    const ownerBranches = branchesByOwner.get(String(owner._id)) || [];
    const primary = ownerBranches[0] || null;
    const approval = formatApproval(owner);

    return {
      id: owner._id,
      status: approval.status,
      isLegacy: approval.isLegacy,
      submittedAt: approval.submittedAt,
      reviewedAt: approval.reviewedAt,
      rejectionReason: approval.rejectionReason,
      owner: {
        id: owner._id,
        name: owner.name,
        email: owner.email,
        phone: owner.phone,
        cnic: owner.cnic || null,
      },
      salon: {
        name: primary ? primary.name : null,
        area: primary ? primary.area : null,
        city: primary ? primary.city : null,
        branchCount: ownerBranches.length,
      },
    };
  });

  return {
    requests,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasNextPage: skip + owners.length < total,
      hasPrevPage: page > 1,
    },
  };
};

// ==========================================
// Stats
// ==========================================

export const getSalonRequestStats = async () => {
  const base = baseSalonOwnerFilter();

  const [total, pending, approved, rejected, notStarted] = await Promise.all([
    userRepository.countSalonOwnerRequests(base),
    userRepository.countSalonOwnerRequests({ ...base, ...statusCondition(SALON_APPROVAL_STATUS.PENDING) }),
    userRepository.countSalonOwnerRequests({ ...base, ...statusCondition(SALON_APPROVAL_STATUS.APPROVED) }),
    userRepository.countSalonOwnerRequests({ ...base, ...statusCondition(SALON_APPROVAL_STATUS.REJECTED) }),
    // Owners who have not been reviewed at account level. Nothing waits for them.
    userRepository.countSalonOwnerRequests({ ...base, "salonApproval.status": "NOT_STARTED" }),
  ]);

  // Owner-level numbers (legacy) plus the salon applications to review.
  return {
    total,
    pending,
    approved,
    rejected,
    notStarted,
    applications: await getApplicationCounts(),
  };
};

// ==========================================
// Details
// ==========================================

export const getSalonRequestDetails = async (requestId) => {
  assertValidObjectId(requestId);

  const owner = await userRepository.findSalonOwnerRequestById({
    _id: requestId,
    ...baseSalonOwnerFilter(),
  });

  if (!owner) {
    throw new Error("REQUEST_NOT_FOUND");
  }

  const branches = await branchRepository.findBranchesByOwnerIds([owner._id]);

  // TRIMLY does not store separate verification documents yet. The only
  // owner-submitted media is the profile photo; the CNIC number is part of
  // the owner information.
  const documents = owner.profilePhoto
    ? [{ type: "PROFILE_PHOTO", label: "Profile photo", url: owner.profilePhoto }]
    : [];

  return {
    id: owner._id,
    ...formatApproval(owner),
    owner: formatOwner(owner),
    branches: branches.map(formatBranch),
    documents,
  };
};

// ==========================================
// Approve / Reject
// ==========================================

const transitionRequest = async (requestId, adminId, nextStatus, rejectionReason) => {
  assertValidObjectId(requestId);

  const filter = { _id: requestId, ...baseSalonOwnerFilter() };

  const existing = await userRepository.findSalonOwnerRequestById(filter);
  if (!existing) {
    throw new Error("REQUEST_NOT_FOUND");
  }

  const currentStatus = resolveSalonApprovalStatus(existing);
  if (currentStatus !== SALON_APPROVAL_STATUS.PENDING) {
    throw new Error(`ALREADY_${currentStatus}`);
  }

  // Atomic: only updates if the request is still PENDING at write time.
  const updated = await userRepository.transitionSalonApprovalStatus(
    { ...filter, "salonApproval.status": SALON_APPROVAL_STATUS.PENDING },
    {
      status: nextStatus,
      reviewedBy: adminId,
      reviewedAt: new Date(),
      rejectionReason: nextStatus === SALON_APPROVAL_STATUS.REJECTED ? rejectionReason : null,
    },
  );

  if (!updated) {
    // Someone else reviewed it between the read and the write.
    const latest = await userRepository.findSalonOwnerRequestById(filter);
    if (!latest) throw new Error("REQUEST_NOT_FOUND");
    throw new Error(`ALREADY_${resolveSalonApprovalStatus(latest)}`);
  }

  return getSalonRequestDetails(requestId);
};

export const approveSalonRequest = async (requestId, adminId) => {
  return transitionRequest(requestId, adminId, SALON_APPROVAL_STATUS.APPROVED);
};

export const rejectSalonRequest = async (requestId, adminId, reason) => {
  const rejectionReason = (reason || "").trim();
  if (!rejectionReason) {
    throw new Error("REJECTION_REASON_REQUIRED");
  }
  return transitionRequest(requestId, adminId, SALON_APPROVAL_STATUS.REJECTED, rejectionReason);
};
