import mongoose from "mongoose";
import User from "../../model/userModel.js";
import Branch from "../../model/branchModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import * as branchRepository from "../../repository/branchRepository.js";
import * as userRepository from "../../repository/userRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import { ROLES } from "../../config/role.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";

export const addBarberToSalon = async (ownerId, branchId, phoneNumber) => {
  // 1. Verify Branch and Ownership
  const branch = await branchRepository.findBranchById(branchId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");
  if (String(branch.ownerId) !== String(ownerId))
    throw new Error("UNAUTHORIZED");

  // 2. Find User by Phone
  const user = await userRepository.findByPhone(phoneNumber);
  if (!user) throw new Error("USER_NOT_FOUND");

  // 3. Verify user has BARBER role
  if (!user.roles.includes(ROLES.BARBER)) {
    throw new Error("USER_NOT_BARBER");
  }

  // 4. Check if profile already exists
  const existingProfile = await barberProfileRepository.findProfileByUserId(
    user._id,
  );

  if (existingProfile) {
    if (existingProfile.currentBranchId) {
      throw new Error("ALREADY_IN_SALON");
    }

    const historyEntry = {
      branchId: branch._id,
      joinedAt: new Date(),
      leftAt: null,
      reason: null,
    };

    return await barberProfileRepository.updateBarberBranchAndHistory(
      existingProfile._id,
      branch._id,
      historyEntry,
    );
  }

  // 5. Create brand new profile
  const newProfile = await barberProfileRepository.createBarberProfileRecord({
    userId: user._id,
    currentBranchId: branch._id,
    bio: "Professional barber",
    specialties: [],
    isAvailable: false,
    employmentHistory: [
      {
        branchId: branch._id,
        joinedAt: new Date(),
        leftAt: null,
        reason: null,
      },
    ],
  });

  return newProfile;
};

export const removeBarberFromSalon = async (
  ownerId,
  barberProfileId,
  reason,
) => {
  // 1. Verify Owner's Branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Find Barber Profile
  const barberProfile =
    await barberProfileRepository.findBarberProfileById(barberProfileId);
  if (!barberProfile) throw new Error("PROFILE_NOT_FOUND");

  // 3. Verify barber belongs to this owner's branch
  if (String(barberProfile.currentBranchId) !== String(branch._id)) {
    throw new Error("UNAUTHORIZED");
  }

  // 4. Update Profile: set currentBranchId to null, update history
  // Find the active employment history entry to set its leftAt date
  const historyEntry = barberProfile.employmentHistory.find(
    (h) => String(h.branchId) === String(branch._id) && h.leftAt === null,
  );

  if (historyEntry) {
    historyEntry.leftAt = new Date();
    historyEntry.reason = reason;
  }

  barberProfile.currentBranchId = null;
  await barberProfile.save();

  return barberProfile;
};

export const getBarbersList = async (ownerId, query = {}) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Fetch paginated barbers
  const result = await barberProfileRepository.findBarbersByBranchIdPaginated(
    branch._id,
    query,
  );

  // 3. Aggregate lifetime stats per barber
  const barberUserIds = result.barbers
    .map((b) => b.userId?._id)
    .filter(Boolean);

  let statsMap = {};
  if (barberUserIds.length > 0) {
    const completedStatus = await Status.findOne({
      name: "COMPLETED",
      type: "BOOKING",
    });

    if (completedStatus) {
      const stats = await Booking.aggregate([
        {
          $match: {
            barberId: { $in: barberUserIds },
            statusId: completedStatus._id,
            deletedAt: null,
          },
        },
        {
          $group: {
            _id: "$barberId",
            completedBookings: { $sum: 1 },
            totalRevenue: { $sum: "$totalAmount" },
          },
        },
      ]);

      stats.forEach((s) => {
        statsMap[String(s._id)] = {
          completedBookings: s.completedBookings,
          totalRevenue: s.totalRevenue,
        };
      });
    }
  }

  // 4. Merge stats into response
  const barbers = result.barbers.map((b) => {
    const userId = b.userId?._id ? String(b.userId._id) : null;
    const currentJob = b.employmentHistory?.find(
      (h) => String(h.branchId) === String(branch._id) && h.leftAt === null,
    );

    return {
      _id: b._id,
      userId: userId,
      name: b.userId?.name || "Unknown",
      email: b.userId?.email || null,
      phone: b.userId?.phone || null,
      profilePhoto: b.userId?.profilePhoto || null,
      bio: b.bio || "",
      specialties: b.specialties || [],
      isAvailable: b.isAvailable || false,
      avgRating: b.avgRating || 0,
      ratingCount: b.ratingCount || 0,
      stats: statsMap[userId] || { completedBookings: 0, totalRevenue: 0 },
      joinedAt: currentJob?.joinedAt || b.createdAt,
    };
  });

  return {
    total: result.total,
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
    barbers,
  };
};

export const getBarberDetail = async (ownerId, barberProfileId) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Fetch barber with populated refs
  const barber =
    await barberProfileRepository.findBarberDetailById(barberProfileId);
  if (!barber) throw new Error("BARBER_NOT_FOUND");

  // 3. Verify barber belongs to this owner's branch
  if (
    !barber.currentBranchId ||
    String(barber.currentBranchId._id) !== String(branch._id)
  ) {
    throw new Error("UNAUTHORIZED");
  }

  // 4. Fetch schedule (existing repository function)
  const schedule =
    await barberScheduleRepository.findScheduleByProfileId(barberProfileId);

  // 5. Aggregate lifetime stats
  const completedStatus = await Status.findOne({
    name: "COMPLETED",
    type: "BOOKING",
  });

  let stats = { completedBookings: 0, totalRevenue: 0 };
  if (completedStatus) {
    const aggResult = await Booking.aggregate([
      {
        $match: {
          barberId: barber.userId._id,
          statusId: completedStatus._id,
          deletedAt: null,
        },
      },
      {
        $group: {
          _id: null,
          completedBookings: { $sum: 1 },
          totalRevenue: { $sum: "$totalAmount" },
        },
      },
    ]);
    if (aggResult.length > 0) {
      stats = {
        completedBookings: aggResult[0].completedBookings,
        totalRevenue: aggResult[0].totalRevenue,
      };
    }
  }

  // 6. Build response
  return {
    _id: barber._id,
    userId: barber.userId?._id || null,
    name: barber.userId?.name || "Unknown",
    email: barber.userId?.email || null,
    phone: barber.userId?.phone || null,
    profilePhoto: barber.userId?.profilePhoto || null,
    bio: barber.bio || "",
    specialties: barber.specialties || [],
    isAvailable: barber.isAvailable || false,
    avgRating: barber.avgRating || 0,
    ratingCount: barber.ratingCount || 0,
    branch: barber.currentBranchId
      ? {
          _id: barber.currentBranchId._id,
          name: barber.currentBranchId.name,
          address: barber.currentBranchId.address,
          area: barber.currentBranchId.area,
          city: barber.currentBranchId.city,
        }
      : null,
    schedule: (schedule || []).map((s) => ({
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      breakStart: s.breakStart || null,
      breakEnd: s.breakEnd || null,
      isWorkingDay: s.isWorkingDay,
    })),
    stats,
    employmentHistory: (barber.employmentHistory || []).map((h) => ({
      branchId: h.branchId
        ? {
            _id: h.branchId._id,
            name: h.branchId.name,
          }
        : null,
      joinedAt: h.joinedAt,
      leftAt: h.leftAt,
      reason: h.reason,
    })),
    createdAt: barber.createdAt,
  };
};

export const getBarberBookings = async (
  ownerId,
  barberProfileId,
  query = {},
) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Fetch barber profile with user info
  const barber =
    await barberProfileRepository.findBarberDetailById(barberProfileId);
  if (!barber) throw new Error("BARBER_NOT_FOUND");

  // 3. Verify ownership
  if (
    !barber.currentBranchId ||
    String(barber.currentBranchId._id) !== String(branch._id)
  ) {
    throw new Error("UNAUTHORIZED");
  }

  // 4. Fetch paginated bookings
  const result = await bookingRepository.findBookingsByBarberPaginated(
    barber.userId._id,
    {
      page: query.page,
      limit: query.limit,
      statusName: query.status || null,
    },
  );

  // 5. Build response
  return {
    barberProfileId: barber._id,
    barberName: barber.userId?.name || "Barber",
    total: result.total,
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
    bookings: result.bookings.map((b) => ({
      _id: b._id,
      appointmentCode: b.appointmentCode,
      bookingDate: b.bookingDate,
      startTime: b.startTime,
      endTime: b.endTime,
      status: {
        name: b.statusId?.name || "UNKNOWN",
      },
      customer: {
        name: b.customerId?.name || "Unknown",
        phone: b.customerId?.phone || null,
        profilePhoto: b.customerId?.profilePhoto || null,
      },
      services: (b.services || []).map((s) => ({
        name: s.name,
        price: s.price,
        durationMinutes: s.durationMinutes,
      })),
      totalAmount: b.totalAmount,
      depositAmount: b.depositAmount,
    })),
  };
};