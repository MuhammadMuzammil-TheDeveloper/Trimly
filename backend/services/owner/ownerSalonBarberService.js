import * as branchRepository from "../../repository/branchRepository.js";
import * as userRepository from "../../repository/userRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";
import * as servicePriceHistoryRepository from "../../repository/servicePriceHistoryRepository.js";
import * as categoryRepository from "../../repository/categoryRepository.js";
import * as statusRepository from "../../repository/statusRepository.js";
import * as scheduleUpdateRequestRepository from "../../repository/scheduleUpdateRequestRepository.js";
import { ROLES } from "../../config/role.js";

export const addBarberToSalon = async (ownerId, phoneNumber) => {
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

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
    // FIX: Use statusRepository
    const completedStatus = await statusRepository.findStatusByName(
      "COMPLETED",
      "BOOKING",
    );

    if (completedStatus) {
      // FIX: Use bookingRepository function
      const stats = await bookingRepository.getBarberLifetimeStats(
        barberUserIds,
        completedStatus._id,
      );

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
  const completedStatus = await statusRepository.findStatusByName(
    "COMPLETED",
    "BOOKING",
  );

  let stats = { completedBookings: 0, totalRevenue: 0 };
  if (completedStatus) {
    // FIX: Use bookingRepository function
    const aggResult = await bookingRepository.getBarberLifetimeStats(
      [barber.userId._id],
      completedStatus._id,
    );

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

export const ownerEditBarberSchedule = async (
  ownerId,
  barberProfileId,
  scheduleArray,
) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Verify barber belongs to this branch
  const barber =
    await barberProfileRepository.findBarberProfileById(barberProfileId);
  if (!barber) throw new Error("BARBER_NOT_FOUND");
  if (
    !barber.currentBranchId ||
    String(barber.currentBranchId) !== String(branch._id)
  ) {
    throw new Error("UNAUTHORIZED");
  }

  // 3. Check for any active (un-applied) request (Using Repos)
  const activeRequestStatuses = await statusRepository.findStatusesByNameArray(
    ["PENDING_OWNER_APPROVAL", "PARTIALLY_APPROVED", "FULLY_APPROVED"],
    "SCHEDULE_REQUEST",
  );

  const existingRequest =
    await scheduleUpdateRequestRepository.findActiveRequestByBarber(
      barberProfileId,
      activeRequestStatuses.map((s) => s._id),
    );

  if (existingRequest) {
    throw new Error("ACTIVE_REQUEST_EXISTS");
  }

  // 4. Get required statuses (Using Repo)
  const approvedDayStatus = await statusRepository.findStatusByName(
    "APPROVED",
    "SCHEDULE_DAY",
  );
  if (!approvedDayStatus) throw new Error("STATUS_NOT_FOUND_APPROVED_DAY");

  const fullyApprovedStatus = await statusRepository.findStatusByName(
    "FULLY_APPROVED",
    "SCHEDULE_REQUEST",
  );
  if (!fullyApprovedStatus) throw new Error("STATUS_NOT_FOUND_FULLY_APPROVED");

  // 5. Build requestedChanges
  const requestedChanges = scheduleArray.map((day) => ({
    dayOfWeek: day.dayOfWeek,
    startTime: day.startTime,
    endTime: day.endTime,
    breakStart: day.breakStart || null,
    breakEnd: day.breakEnd || null,
    isWorkingDay: day.isWorkingDay,
    statusId: approvedDayStatus._id,
  }));

  // 6. Effective date = 7 days from now
  const effectiveDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  // 7. Create request
  const request = await scheduleUpdateRequestRepository.createRequest({
    barberProfileId,
    branchId: branch._id,
    requestedChanges,
    overallStatusId: fullyApprovedStatus._id,
    effectiveDate,
    reviewedBy: ownerId,
    reviewedAt: new Date(),
  });

  return {
    requestId: request._id,
    barberProfileId,
    effectiveDate: request.effectiveDate,
    totalDays: requestedChanges.length,
    message: `Schedule change saved. It will be applied on ${request.effectiveDate.toISOString().split("T")[0]} (7 days from now).`,
  };
};

export const getServicesList = async (ownerId, query = {}) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Fetch services
  const result = await serviceRepository.findServicesByBranchPaginated(
    branch._id,
    {
      page: query.page,
      limit: query.limit,
      search: query.search || "",
      categoryId: query.categoryId || null,
      isActive: query.isActive,
    },
  );

  // 3. Format response
  return {
    total: result.total,
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
    services: result.services.map((s) => ({
      _id: s._id,
      name: s.name,
      description: s.description || "",
      price: s.price,
      durationMinutes: s.durationMinutes,
      discountPercentage: s.discountPercentage || 0,
      finalPrice:
        s.discountPercentage > 0
          ? Math.round(s.price * (1 - s.discountPercentage / 100))
          : s.price,
      category: s.categoryId
        ? { _id: s.categoryId._id, name: s.categoryId.name }
        : null,
      isActive: s.isActive,
      createdAt: s.createdAt,
    })),
  };
};

export const createService = async (ownerId, payload) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Verify category exists and belongs to this branch (Using Repository)
  const category = await categoryRepository.findCategoryByIdAndBranch(
    payload.categoryId,
    branch._id,
  );
  if (!category) throw new Error("INVALID_CATEGORY");

  // 3. Check for duplicate service name in this branch
  const existingService = await serviceRepository.findServiceByName(
    branch._id,
    payload.name,
  );
  if (existingService) throw new Error("SERVICE_EXISTS");

  // 4. Create the service
  const newService = await serviceRepository.createServiceRecord({
    branchId: branch._id,
    categoryId: payload.categoryId,
    name: payload.name,
    description: payload.description || "",
    price: payload.price,
    durationMinutes: payload.durationMinutes,
    discountPercentage: payload.discountPercentage || 0,
    isActive: payload.isActive !== undefined ? payload.isActive : true,
  });

  // 5. Create initial price history entry
  await servicePriceHistoryRepository.createPriceHistoryRecord({
    serviceId: newService._id,
    oldPrice: 0, // New service
    newPrice: newService.price,
    changedBy: ownerId,
  });

  // 6. Return formatted response
  return {
    _id: newService._id,
    name: newService.name,
    description: newService.description,
    price: newService.price,
    durationMinutes: newService.durationMinutes,
    discountPercentage: newService.discountPercentage,
    finalPrice:
      newService.discountPercentage > 0
        ? Math.round(
            newService.price * (1 - newService.discountPercentage / 100),
          )
        : newService.price,
    category: {
      _id: category._id,
      name: category.name,
    },
    isActive: newService.isActive,
    createdAt: newService.createdAt,
  };
};

export const updateService = async (ownerId, serviceId, payload) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Find existing service
  const existingService = await serviceRepository.findServiceById(branch._id, serviceId);
  if (!existingService) throw new Error("SERVICE_NOT_FOUND");

  // 3. Check for category change
  let category = null;
  if (
    payload.categoryId &&
    payload.categoryId !== String(existingService.categoryId)
  ) {
    category = await categoryRepository.findCategoryByIdAndBranch(
      payload.categoryId,
      branch._id,
    );
    if (!category) throw new Error("INVALID_CATEGORY");
  }

  // 4. Handle Price Change & History
  const priceChanged =
    payload.price !== undefined && payload.price !== existingService.price;

  if (priceChanged) {
    await servicePriceHistoryRepository.createPriceHistoryRecord({
      serviceId: existingService._id,
      oldPrice: existingService.price,
      newPrice: payload.price,
      changedBy: ownerId,
    });
  }

  // 5. Update the service
  const updatedService = await serviceRepository.updateServiceRecord(
    serviceId,
    payload,
  );

  // 6. Format response
  return {
    _id: updatedService._id,
    name: updatedService.name,
    description: updatedService.description,
    price: updatedService.price,
    durationMinutes: updatedService.durationMinutes,
    discountPercentage: updatedService.discountPercentage,
    finalPrice:
      updatedService.discountPercentage > 0
        ? Math.round(
            updatedService.price *
              (1 - updatedService.discountPercentage / 100),
          )
        : updatedService.price,
    isActive: updatedService.isActive,
    priceChanged: priceChanged,
    message: priceChanged
      ? "Service updated successfully. Price change recorded in history."
      : "Service updated successfully.",
  };
};

export const deleteService = async (ownerId, serviceId) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Find existing service (using the updated findServiceById)
  const existingService = await serviceRepository.findServiceById(branch._id, serviceId);
  if (!existingService) throw new Error("SERVICE_NOT_FOUND");

  // 3. Soft delete the service
  await serviceRepository.softDeleteService(serviceId);

  return {
    serviceId,
    message: "Service deleted successfully.",
  };
};

export const getServicePriceHistory = async (ownerId, serviceId, query = {}) => {
  // 1. Verify owner's branch
  const branch = await branchRepository.findBranchByOwnerId(ownerId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");

  // 2. Verify service belongs to this owner's branch
  const existingService = await serviceRepository.findServiceById(branch._id, serviceId);
  if (!existingService) throw new Error("SERVICE_NOT_FOUND");

  // 3. Fetch history
  const result = await servicePriceHistoryRepository.findPriceHistoryByServiceId(
    serviceId,
    { page: query.page, limit: query.limit }
  );

  // 4. Format response
  return {
    serviceId: existingService._id,
    serviceName: existingService.name,
    currentPrice: existingService.price,
    total: result.total,
    page: result.page,
    limit: result.limit,
    totalPages: result.totalPages,
    history: result.history.map((h) => ({
      _id: h._id,
      oldPrice: h.oldPrice,
      newPrice: h.newPrice,
      changedBy: h.changedBy
        ? { name: h.changedBy.name, email: h.changedBy.email }
        : { name: "System/Deleted User", email: null },
      changedAt: h.createdAt,
    })),
  };
};