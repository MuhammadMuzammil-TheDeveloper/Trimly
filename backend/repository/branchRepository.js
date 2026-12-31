import { escapeRegex } from "../utils/escapeRegex.js";
import Branch from "../model/branchModel.js";
import mongoose from "mongoose";
import { approvedBranchFilter } from "../config/branchVisibility.js";

// Public reads: not deleted AND approved. `$and` keeps this safe next to the
// `$or` that some queries already use.
const publicBranchQuery = (extra = {}) => ({
  $and: [{ deletedAt: null }, approvedBranchFilter(), extra],
});

// Fields a customer may see. Review data, photos' storage ids and the owner's
// private details are never selected here.
const PUBLIC_LIST_FIELDS =
  "name address area city location isOpen avgRating ratingCount ownerId createdAt updatedAt";

export const findAllActiveBranches = async (filters = {}) => {
  const query = {};

  if (filters.city) {
    query.city = {
      $regex: escapeRegex(filters.city),
      $options: "i",
    };
  }

  if (filters.area) {
    query.area = {
      $regex: escapeRegex(filters.area),
      $options: "i",
    };
  }

  if (filters.isOpen !== undefined) {
    query.isOpen = filters.isOpen;
  }

  return await Branch.find(publicBranchQuery(query))
    .select(PUBLIC_LIST_FIELDS)
    .sort({
      avgRating: -1,
      createdAt: -1,
    });
};

// Private read (owner, admin, statistics...): any non-deleted salon, whatever
// its review state. Customers must use findApprovedBranchById instead.
export const findBranchById = async (branchId) => {
  return await Branch.findOne({
    _id: branchId,
    deletedAt: null,
  }).select(
    "name address area city location isOpen avgRating ratingCount ownerId approvalStatus createdAt updatedAt",
  );
};

// Public read of one salon.
export const findApprovedBranchById = async (branchId) => {
  if (!mongoose.Types.ObjectId.isValid(branchId)) return null;
  return await Branch.findOne(publicBranchQuery({ _id: branchId })).select(
    `${PUBLIC_LIST_FIELDS} businessPhone salonType description amenities photos`,
  );
};

// What the booking rules need to know about a salon.
export const findBranchHours = async (branchId) => {
  if (!mongoose.Types.ObjectId.isValid(branchId)) return null;
  return await Branch.findById(branchId).select("openingHours isOpen").lean();
};

// ObjectIds of every approved salon, for queries that span all salons.
export const findAllApprovedBranchObjectIds = async () =>
  Branch.distinct("_id", publicBranchQuery());

export const isBranchApprovedById = async (branchId) => {
  if (!mongoose.Types.ObjectId.isValid(branchId)) return false;
  return Boolean(
    await Branch.exists(publicBranchQuery({ _id: branchId })),
  );
};

// Keeps only the approved ids of a list (one query).
export const findApprovedBranchIds = async (branchIds) => {
  const ids = branchIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
  if (!ids.length) return [];
  const rows = await Branch.find(publicBranchQuery({ _id: { $in: ids } }))
    .select("_id")
    .lean();
  return rows.map((row) => String(row._id));
};

export const searchBranches = async (searchText) => {
  return await Branch.find(publicBranchQuery({
    $or: [
      {
        name: {
          $regex: escapeRegex(searchText),
          $options: "i",
        },
      },
      {
        area: {
          $regex: escapeRegex(searchText),
          $options: "i",
        },
      },
      {
        city: {
          $regex: escapeRegex(searchText),
          $options: "i",
        },
      },
      {
        address: {
          $regex: escapeRegex(searchText),
          $options: "i",
        },
      },
    ],
  }))
    .select(PUBLIC_LIST_FIELDS)
    .sort({
      avgRating: -1,
      createdAt: -1,
    });
};

export const findBranchesByArea = async (area) => {
  return await Branch.find(publicBranchQuery({
    area: {
      $regex: escapeRegex(area),
      $options: "i",
    },
  }))
    .select(PUBLIC_LIST_FIELDS)
    .sort({
      avgRating: -1,
      createdAt: -1,
    });
};

// API - Get Salon Opening Hours

// API - Get Salon Opening Hours
export const findSalonOpeningHoursById = async (branchId) => {
  if (!mongoose.Types.ObjectId.isValid(branchId)) {
    return null;
  }

  return await Branch.findOne(publicBranchQuery({ _id: branchId }))
    .select(
      "name avgRating ratingCount location openingHours workingHours businessHours",
    )
    .lean();
};

export const findNearbyBranches = async ({
  longitude,
  latitude,
  radiusMeters,
}) => {
  return Branch.find(publicBranchQuery({
    location: {
      $near: {
        $geometry: {
          type: "Point",
          coordinates: [longitude, latitude],
        },
        $maxDistance: radiusMeters,
      },
    },
  }))
    .select(PUBLIC_LIST_FIELDS)
    .lean();
};

export const findBranchByOwnerId = async (ownerId) => {
  return await Branch.findOne({ ownerId, deletedAt: null });
};


export const updateBranchPolicy = async (branchId, policy) => {
  return await Branch.findByIdAndUpdate(
    branchId,
    { $set: { policy } },
    { returnDocument: "after", runValidators: true },
  ).lean();
};

export const atomicUpdateBranchRating = async (branchId, newRating) => {
  return await Branch.findByIdAndUpdate(
    branchId,
    [
      {
        $set: {
          ratingCount: {
            $add: [{ $ifNull: ["$ratingCount", 0] }, 1],
          },
          avgRating: {
            $round: [
              {
                $divide: [
                  {
                    $add: [
                      {
                        $multiply: [
                          { $ifNull: ["$avgRating", 0] },
                          { $ifNull: ["$ratingCount", 0] },
                        ],
                      },
                      newRating,
                    ],
                  },
                  {
                    $add: [
                      { $ifNull: ["$ratingCount", 0] },
                      1,
                    ],
                  },
                ],
              },
              1,
            ],
          },
        },
      },
    ],
    {
      returnDocument: "after",
      updatePipeline: true,
    },
  );
};

// ==========================================
// Admin: Salon owner registration requests
// ==========================================

export const findBranchesByOwnerIds = async (ownerIds) => {
  return await Branch.find({
    ownerId: { $in: ownerIds },
    deletedAt: null,
  })
    .select(
      "ownerId name address area city location openingHours isOpen avgRating ratingCount createdAt updatedAt",
    )
    .sort({ createdAt: 1 })
    .lean();
};

// Owner ids whose (non-deleted) branch name, area or city match the regex.
export const findOwnerIdsByBranchText = async (regex) => {
  return await Branch.distinct("ownerId", {
    deletedAt: null,
    $or: [{ name: regex }, { area: regex }, { city: regex }],
  });
};

// Owner-defined break rules of a salon (min duration, daily limit).
export const findBranchBreakPolicy = async (branchId) => {
  const branch = await Branch.findOne({ _id: branchId, deletedAt: null })
    .select("policy")
    .lean();

  return branch?.policy ?? null;
};

// Writes totals recalculated from the reviews themselves.
export const setBranchRating = async (id, avgRating, ratingCount) =>
  Branch.findByIdAndUpdate(id, { $set: { avgRating, ratingCount } });
