import mongoose from "mongoose";
import Branch from "../model/branchModel.js";
import { BRANCH_APPROVAL_STATUS } from "../config/salonApproval.js";
import { approvedBranchFilter } from "../config/branchVisibility.js";

const { DRAFT, PENDING, APPROVED, REJECTED } = BRANCH_APPROVAL_STATUS;

const validId = (id) => mongoose.Types.ObjectId.isValid(id);

export const createDraft = async (data) =>
  (await Branch.create({ ...data, approvalStatus: DRAFT, revision: 1 })).toObject();

export const findByRequestKey = async (ownerId, createRequestKey) =>
  Branch.findOne({ ownerId, createRequestKey, deletedAt: null }).lean();

export const findOwned = async (id, ownerId) =>
  validId(id) ? Branch.findOne({ _id: id, ownerId, deletedAt: null }).lean() : null;

export const listOwned = async (ownerId) =>
  Branch.find({ ownerId, deletedAt: null, approvalStatus: { $ne: null } })
    .sort({ createdAt: -1 })
    .lean();

export const countOpenApplications = async (ownerId) =>
  Branch.countDocuments({
    ownerId,
    deletedAt: null,
    approvalStatus: { $in: [DRAFT, PENDING, REJECTED] },
  });

// Approved salons an owner can operate (staff, services, statistics...).
export const listApprovedOwned = async (ownerId) =>
  Branch.find({ $and: [{ ownerId, deletedAt: null }, approvedBranchFilter()] })
    .select("name address area city approvalStatus isOpen createdAt")
    .sort({ createdAt: 1 })
    .lean();

// Owner change, only while the stored revision and state are still the ones
// the owner saw. Returns null when somebody got there first.
export const updateIfCurrent = async (
  id,
  ownerId,
  revision,
  { set = {}, unset = {} },
) => {
  const update = { $set: set, $inc: { revision: 1 } };
  if (Object.keys(unset).length) update.$unset = unset;
  return Branch.findOneAndUpdate(
    {
      _id: id,
      ownerId,
      deletedAt: null,
      revision,
      approvalStatus: { $in: [DRAFT, REJECTED] },
    },
    update,
    { new: true },
  ).lean();
};

export const submitIfCurrent = async (id, ownerId, revision, set) =>
  Branch.findOneAndUpdate(
    {
      _id: id,
      ownerId,
      deletedAt: null,
      revision,
      approvalStatus: { $in: [DRAFT, REJECTED] },
    },
    {
      $set: {
        ...set,
        approvalStatus: PENDING,
        submittedAt: new Date(),
        submittedRevision: revision + 1,
        rejectionReason: null,
        reviewedAt: null,
        reviewedBy: null,
      },
      $inc: { revision: 1 },
    },
    { new: true },
  ).lean();

// ---------------------------------------------------------------------------
// Admin review
// ---------------------------------------------------------------------------

const adminFilter = async ({ status, ownerIds, regex }) => {
  const filter = {
    deletedAt: null,
    approvalStatus: status && status !== "ALL" ? status : { $in: [PENDING, APPROVED, REJECTED] },
    // Applications only: salons that were never submitted have no submittedAt.
    submittedAt: { $ne: null },
  };
  if (regex) {
    filter.$or = [
      { name: regex },
      { area: regex },
      { city: regex },
      { address: regex },
      ...(ownerIds?.length ? [{ ownerId: { $in: ownerIds } }] : []),
    ];
  }
  return filter;
};

export const listForAdmin = async ({ status, ownerIds, regex, skip, limit }) => {
  const filter = await adminFilter({ status, ownerIds, regex });
  const oldestFirst = status === PENDING;
  const [items, total] = await Promise.all([
    Branch.find(filter)
      .populate("ownerId", "name email phone cnic isVerified")
      .sort({ submittedAt: oldestFirst ? 1 : -1, _id: oldestFirst ? 1 : -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Branch.countDocuments(filter),
  ]);
  return { items, total };
};

export const findForAdmin = async (id) =>
  validId(id)
    ? Branch.findOne({ _id: id, deletedAt: null, approvalStatus: { $in: [PENDING, APPROVED, REJECTED] } })
        .populate("ownerId", "name email phone cnic isVerified createdAt")
        .populate("reviewedBy", "name email")
        .populate("reviewHistory.reviewedBy", "name")
        .lean()
    : null;

// Decision on the exact submitted version. Never matches a salon the admin owns.
export const decideIfCurrent = async (id, revision, reviewerId, decision) =>
  Branch.findOneAndUpdate(
    {
      _id: id,
      deletedAt: null,
      approvalStatus: PENDING,
      revision,
      ownerId: { $ne: reviewerId },
    },
    {
      $set: {
        approvalStatus: decision.status,
        reviewedAt: decision.reviewedAt,
        reviewedBy: reviewerId,
        rejectionReason: decision.status === REJECTED ? decision.reason : null,
      },
      $push: {
        reviewHistory: {
          revision,
          decision: decision.status,
          reviewedBy: reviewerId,
          reviewedAt: decision.reviewedAt,
          reason: decision.reason ?? null,
        },
      },
    },
    { new: true },
  ).lean();

export const countByStatus = async () => {
  const rows = await Branch.aggregate([
    {
      $match: {
        deletedAt: null,
        $or: [
          { approvalStatus: DRAFT },
          // Review states count only real applications (the admin list does the
          // same): a salon never submitted through the flow has no submittedAt.
          { approvalStatus: { $in: [PENDING, APPROVED, REJECTED] }, submittedAt: { $ne: null } },
        ],
      },
    },
    { $group: { _id: "$approvalStatus", count: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [r._id, r.count]));
};

// Distinct review states of an owner's applications (login summary).
export const findOwnerApplicationStatuses = async (ownerId) =>
  Branch.distinct("approvalStatus", { ownerId, deletedAt: null, approvalStatus: { $ne: null } });
