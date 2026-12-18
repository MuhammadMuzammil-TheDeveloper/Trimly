import Branch from "../model/branchModel.js";
import mongoose from "mongoose";

export const findAllActiveBranches = async (filters = {}) => {
  const query = {
    deletedAt: null,
  };

  if (filters.city) {
    query.city = {
      $regex: filters.city,
      $options: "i",
    };
  }

  if (filters.area) {
    query.area = {
      $regex: filters.area,
      $options: "i",
    };
  }

  if (filters.isOpen !== undefined) {
    query.isOpen = filters.isOpen;
  }

  return await Branch.find(query)
    .select(
      "name address area city location isOpen avgRating ratingCount ownerId createdAt updatedAt",
    )
    .sort({
      avgRating: -1,
      createdAt: -1,
    });
};

export const findBranchById = async (branchId) => {
  return await Branch.findOne({
    _id: branchId,
    deletedAt: null,
  }).select(
    "name address area city location isOpen avgRating ratingCount ownerId createdAt updatedAt",
  );
};

export const searchBranches = async (searchText) => {
  return await Branch.find({
    deletedAt: null,

    $or: [
      {
        name: {
          $regex: searchText,
          $options: "i",
        },
      },
      {
        area: {
          $regex: searchText,
          $options: "i",
        },
      },
      {
        city: {
          $regex: searchText,
          $options: "i",
        },
      },
      {
        address: {
          $regex: searchText,
          $options: "i",
        },
      },
    ],
  })
    .select(
      "name address area city location isOpen avgRating ratingCount ownerId createdAt updatedAt",
    )
    .sort({
      avgRating: -1,
      createdAt: -1,
    });
};

export const findBranchesByArea = async (area) => {
  return await Branch.find({
    deletedAt: null,
    area: {
      $regex: area,
      $options: "i",
    },
  })
    .select(
      "name address area city location isOpen avgRating ratingCount ownerId createdAt updatedAt",
    )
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

  return await Branch.findOne({
    _id: branchId,
    deletedAt: null,
  })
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
  return Branch.find({
    deletedAt: null,
    location: {
      $near: {
        $geometry: {
          type: "Point",
          coordinates: [longitude, latitude],
        },
        $maxDistance: radiusMeters,
      },
    },
  }).lean();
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
