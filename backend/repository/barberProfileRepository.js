import { escapeRegex } from "../utils/escapeRegex.js";
import BarberProfile from "../model/barberProfileModel.js";
import mongoose from "mongoose";

export const findBarbersByBranchId = async (branchId) => {
  return await BarberProfile.find({
    currentBranchId: branchId,
    isAvailable: true,
    deletedAt: null,
  })
    .select(
      "userId currentBranchId bio specialties isAvailable unavailableFrom unavailableTo unavailabilityReason avgRating ratingCount",
    )
    .populate("userId", "name email phone profilePhoto")
    .sort({ avgRating: -1, createdAt: -1 });
};

export const acquireBookingWriteLock = async (barberProfileId, session) => {
  return BarberProfile.findOneAndUpdate(
    {
      _id: barberProfileId,
      deletedAt: null,
    },
    {
      $inc: { bookingLockVersion: 1 },
    },
    {
      new: true,
      session,
    },
  ).select("_id");
};

export const findBarberById = async (barberId) => {
  return await BarberProfile.findOne({
    _id: barberId,
    deletedAt: null,
  })
    .select(
      "userId currentBranchId bio specialties isAvailable unavailableFrom unavailableTo unavailabilityReason avgRating ratingCount",
    )
    .populate("userId", "name email phone profilePhoto")
    .populate("currentBranchId", "name address area city isOpen avgRating");
};

export const findActiveBarberProfile = async (barberId) => {
  return await BarberProfile.findOne({ _id: barberId, deletedAt: null }).lean();
};

export const findBarberProfileForAvailability = async (barberId) => {
  return await BarberProfile.findOne({ _id: barberId, deletedAt: null })
    .select("_id userId currentBranchId isAvailable")
    .lean();
};

export const findProfileByUserId = async (userId) => {
  return await BarberProfile.findOne({
    userId,
    deletedAt: null,
  }).populate("currentBranchId", "name address area city");
};

export const findBarberProfile = async (barberProfileId) => {
  return await BarberProfile.findOne({
    _id: barberProfileId,
    deletedAt: null,
  }).lean();
};

// The owner's on/off switch: while off, customers cannot book this barber.
export const setBarberAvailable = async (barberProfileId, isAvailable) => {
  return await BarberProfile.findByIdAndUpdate(
    barberProfileId,
    { $set: { isAvailable } },
    { returnDocument: "after" },
  ).select("_id userId currentBranchId isAvailable");
};

export const updateBarberUnavailability = async (
  barberProfileId,
  { unavailableFrom, unavailableTo, unavailabilityReason },
) => {
  return await BarberProfile.findByIdAndUpdate(
    barberProfileId,
    {
      $set: {
        unavailableFrom,
        unavailableTo,
        unavailabilityReason,
      },
    },
    { returnDocument: "after" },
  ).select(
    "_id userId currentBranchId isAvailable unavailableFrom unavailableTo unavailabilityReason",
  );
};

export const updateBarberProfile = async (barberProfileId, updateData) => {
  return await BarberProfile.findByIdAndUpdate(
    barberProfileId,
    { $set: updateData },
    { returnDocument: "after", runValidators: true },
  ).populate("userId", "name email phone profilePhoto");
};

export const atomicUpdateBarberRating = async (barberProfileId, newRating) => {
  return await BarberProfile.findByIdAndUpdate(
    barberProfileId,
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
                      Number(newRating),
                    ],
                  },
                  {
                    $add: [{ $ifNull: ["$ratingCount", 0] }, 1],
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
      updatePipeline: true,
      returnDocument: "after",
    },
  );
};

export const findBarberProfileById = async (profileId) => {
  return await BarberProfile.findOne({ _id: profileId, deletedAt: null });
};

export const createBarberProfileRecord = async (profileData) => {
  return await BarberProfile.create(profileData);
};

export const updateBarberBranchAndHistory = async (
  profileId,
  newBranchId,
  historyEntry,
) => {
  return await BarberProfile.findByIdAndUpdate(
    profileId,
    {
      $set: {
        currentBranchId: newBranchId,
        isAvailable: true,
        unavailableFrom: null,
        unavailableTo: null,
        unavailabilityReason: null,
      },
      $push: { employmentHistory: historyEntry },
    },
    { returnDocument: "after" },
  );
};

export const findBarbersByBranchIdPaginated = async (
  branchId,
  options = {},
) => {
  const {
    page = 1,
    limit = 10,
    search = "",
    sortBy = "createdAt",
    sortOrder = "desc",
  } = options;

  const skip = (page - 1) * limit;

  const filter = {
    currentBranchId: branchId,
    deletedAt: null,
  };

  // Search filter (name, phone, email via userId populate)
  // Since name/phone/email are in User, we need to search via aggregation OR pre-fetch user IDs
  let matchingUserIds = null;
  if (search) {
    const User = (await import("../model/userModel.js")).default;
    const users = await User.find({
      deletedAt: null,
      $or: [
        { name: { $regex: escapeRegex(search), $options: "i" } },
        { phone: { $regex: escapeRegex(search), $options: "i" } },
        { email: { $regex: escapeRegex(search), $options: "i" } },
      ],
    })
      .select("_id")
      .lean();
    matchingUserIds = users.map((u) => u._id);
    filter.userId = { $in: matchingUserIds };
  }

  const sortOptions = {};
  if (sortBy === "name") {
    sortOptions["userId.name"] = sortOrder === "asc" ? 1 : -1;
  } else if (sortBy === "rating") {
    sortOptions.avgRating = sortOrder === "asc" ? 1 : -1;
  } else if (sortBy === "joinedAt") {
    sortOptions["employmentHistory.joinedAt"] = sortOrder === "asc" ? 1 : -1;
  } else {
    sortOptions.createdAt = sortOrder === "asc" ? 1 : -1;
  }

  const [barbers, total] = await Promise.all([
    BarberProfile.find(filter)
      .populate("userId", "name email phone profilePhoto")
      .populate("currentBranchId", "name")
      .sort(sortOptions)
      .skip(skip)
      .limit(limit)
      .lean(),
    BarberProfile.countDocuments(filter),
  ]);

  return {
    barbers,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const findBarberDetailById = async (barberProfileId) => {
  return await BarberProfile.findOne({
    _id: barberProfileId,
    deletedAt: null,
  })
    .populate("userId", "name email phone profilePhoto roles")
    .populate("currentBranchId", "name address area city")
    .populate("employmentHistory.branchId", "name address area city")
    .lean();
};

// Writes totals recalculated from the reviews themselves.
export const setBarberRating = async (id, avgRating, ratingCount) =>
  BarberProfile.findByIdAndUpdate(id, { $set: { avgRating, ratingCount } });

// Every barber of a salon, whatever their own availability toggle says.
export const findAllBarbersOfBranch = async (branchId) => {
  return await BarberProfile.find({ currentBranchId: branchId, deletedAt: null })
    .select("userId currentBranchId specialties avgRating ratingCount unavailableFrom unavailableTo unavailabilityReason")
    .populate("userId", "name phone profilePhoto")
    .lean();
};

export const findBarberProfileWithUserById = async (profileId) => {
  return await BarberProfile.findOne({ _id: profileId, deletedAt: null })
    .populate("userId", "name phone profilePhoto")
    .lean();
};
