import { effectiveDiscountNow, priceAfterPercent } from "../booking/servicePricingService.js";
import * as branchRepository from "../../repository/branchRepository.js";
import { startApplication } from "./salonApplicationService.js";
import * as salonApplicationRepository from "../../repository/salonApplicationRepository.js";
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
import { isBranchApproved } from "../../config/branchVisibility.js";
import { appointmentStartOf } from "../booking/cancellationPolicy.js";
import { karachiDayStart } from "../booking/unassignedBookingService.js";

// HELPER FUNCTION
export const verifyBranchOwnership = async (ownerId, branchId) => {
  const branch = await branchRepository.findBranchById(branchId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");
  if (String(branch.ownerId) !== String(ownerId)) {
    throw new Error("UNAUTHORIZED");
  }
  // Operational features belong to approved salons only.
  if (!isBranchApproved(branch)) throw new Error("BRANCH_NOT_APPROVED");
  return branch;
};

// Schedule change requests of this salon that wait for the owner.
export const listPendingScheduleRequests = async (ownerId, branchId) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);
  const rows = await scheduleUpdateRequestRepository.findPendingRequestsByBranch(branch._id);
  return {
    branchId: String(branch._id),
    requests: rows.map((row) => ({
      requestId: String(row._id),
      barberProfileId: String(row.barberProfileId?._id ?? row.barberProfileId),
      barberName: row.barberProfileId?.userId?.name ?? "Barber",
      effectiveDate: row.effectiveDate,
      createdAt: row.createdAt,
      days: row.requestedChanges.map((day) => ({
        dayOfWeek: day.dayOfWeek,
        isWorkingDay: day.isWorkingDay,
        startTime: day.startTime,
        endTime: day.endTime,
        breakStart: day.breakStart ?? null,
        breakEnd: day.breakEnd ?? null,
        status: day.statusId?.name ?? "PENDING",
      })),
    })),
  };
};

// The owner works as a barber in one of their own salons, on the same account.
// Safe to repeat: the same salon again changes nothing.
export const enableOwnerAsBarber = async (ownerId, branchId) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  const profile = await barberProfileRepository.findProfileByUserId(ownerId);
  const currentId = profile?.currentBranchId?._id ?? profile?.currentBranchId;
  // A barber profile is in one salon at a time.
  if (currentId && String(currentId) !== String(branch._id)) {
    throw new Error("ALREADY_IN_SALON");
  }

  let saved = profile;
  if (!currentId) {
    const historyEntry = { branchId: branch._id, joinedAt: new Date(), leftAt: null, reason: null };
    saved = profile
      ? await barberProfileRepository.updateBarberBranchAndHistory(profile._id, branch._id, historyEntry)
      : await barberProfileRepository.createBarberProfileRecord({
          userId: ownerId,
          currentBranchId: branch._id,
          bio: "",
          specialties: [],
          isAvailable: true,
          employmentHistory: [historyEntry],
        });
  }

  const user = await userRepository.addRole(ownerId, ROLES.BARBER);
  if (!user) throw new Error("USER_NOT_FOUND");

  return {
    barberProfileId: String(saved._id),
    branchId: String(branch._id),
    roles: [...user.roles],
  };
};

export const addBarberToSalon = async (ownerId, branchId, phoneNumber) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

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
    isAvailable: true,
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
  branchId,
  barberProfileId,
  reason,
) => {
  // 1. Verify Owner's Branch
  const branch = await verifyBranchOwnership(ownerId, branchId);

  // 2. Find Barber Profile
  const barberProfile =
    await barberProfileRepository.findBarberProfileById(barberProfileId);
  if (!barberProfile) throw new Error("PROFILE_NOT_FOUND");

  // 3. Verify barber belongs to this owner's branch
  if (String(barberProfile.currentBranchId) !== String(branch._id)) {
    throw new Error("UNAUTHORIZED");
  }

  // 3b. A barber with upcoming paid bookings cannot be removed: the owner
  // gives those bookings to another barber (or cancels them) first.
  const now = new Date();
  const upcoming = (
    await bookingRepository.findSubstitutableBookings({
      branchId: branch._id,
      barberUserId: barberProfile.userId,
      fromDate: karachiDayStart(now),
    })
  ).filter((booking) => appointmentStartOf(booking) > now);
  if (upcoming.length > 0) {
    const error = new Error("BARBER_HAS_UPCOMING_BOOKINGS");
    error.details = { count: upcoming.length };
    throw error;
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

export const getBarbersList = async (ownerId, branchId, query = {}) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  const result = await barberProfileRepository.findBarbersByBranchIdPaginated(
    branch._id,
    query,
  );

  const barberUserIds = result.barbers
    .map((b) => b.userId?._id)
    .filter(Boolean);

  let statsMap = {};
  if (barberUserIds.length > 0) {
    const completedStatus = await statusRepository.findStatusByName(
      "COMPLETED",
      "BOOKING",
    );

    if (completedStatus) {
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
      unavailableFrom: b.unavailableFrom || null,
      unavailableTo: b.unavailableTo || null,
      unavailabilityReason: b.unavailabilityReason || null,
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

export const getBarberDetail = async (ownerId, branchId, barberProfileId) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  const barber =
    await barberProfileRepository.findBarberDetailById(barberProfileId);
  if (!barber) throw new Error("BARBER_NOT_FOUND");

  if (
    !barber.currentBranchId ||
    String(barber.currentBranchId._id) !== String(branch._id)
  ) {
    throw new Error("UNAUTHORIZED");
  }

  const schedule =
    await barberScheduleRepository.findScheduleByProfileId(barberProfileId);

  const completedStatus = await statusRepository.findStatusByName(
    "COMPLETED",
    "BOOKING",
  );

  let stats = { completedBookings: 0, totalRevenue: 0 };
  if (completedStatus) {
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
    unavailableFrom: barber.unavailableFrom || null,
    unavailableTo: barber.unavailableTo || null,
    unavailabilityReason: barber.unavailabilityReason || null,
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
  branchId,
  barberProfileId,
  query = {},
) => {
  // 1. Verify owner's branch
  const branch = await verifyBranchOwnership(ownerId, branchId);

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
      branchId: branch._id,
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
  branchId,
  barberProfileId,
  scheduleArray,
) => {
  // 1. Verify owner's branch
  const branch = await verifyBranchOwnership(ownerId, branchId);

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

export const getServicesList = async (ownerId, branchId, query = {}) => {
  // 1. Verify owner's branch
  const branch = await verifyBranchOwnership(ownerId, branchId);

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

  // 3. Format response. `discountPercentage` is the discount active right now
  // (see serviceDiscountService); it does not decide the price of future bookings.
  const discountNow = await effectiveDiscountNow(branch._id);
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
      discountPercentage: discountNow(s._id),
      finalPrice: priceAfterPercent(s.price, discountNow(s._id)),
      category: s.categoryId
        ? { _id: s.categoryId._id, name: s.categoryId.name }
        : null,
      isActive: s.isActive,
      createdAt: s.createdAt,
    })),
  };
};

export const createService = async (ownerId, branchId, payload) => {
  // 1. Verify owner's branch
  const branch = await verifyBranchOwnership(ownerId, branchId);

  // 2. A chosen category must belong to this branch; with none chosen, use the default one.
  const category = payload.categoryId
    ? await categoryRepository.findCategoryByIdAndBranch(payload.categoryId, branch._id)
    : await categoryRepository.findOrCreateDefaultCategory(branch._id);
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
    categoryId: category._id,
    name: payload.name,
    description: payload.description || "",
    price: payload.price,
    durationMinutes: payload.durationMinutes,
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
    discountPercentage: (await effectiveDiscountNow(branch._id))(newService._id),
    finalPrice: priceAfterPercent(
      newService.price,
      (await effectiveDiscountNow(branch._id))(newService._id),
    ),
    category: {
      _id: category._id,
      name: category.name,
    },
    isActive: newService.isActive,
    createdAt: newService.createdAt,
  };
};

export const updateService = async (ownerId, branchId, serviceId, payload) => {
  // 1. Verify owner's branch
  const branch = await verifyBranchOwnership(ownerId, branchId);

  // 2. Find existing service
  const existingService = await serviceRepository.findServiceById(
    branch._id,
    serviceId,
  );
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
  // A discount can no longer be set or removed through the service itself:
  // the old field is ignored, so it can never remove a scheduled discount.
  const { discountPercentage: _legacyDiscount, ...updatable } = payload;
  const updatedService = await serviceRepository.updateServiceRecord(
    serviceId,
    updatable,
  );

  // 6. Format response
  return {
    _id: updatedService._id,
    name: updatedService.name,
    description: updatedService.description,
    price: updatedService.price,
    durationMinutes: updatedService.durationMinutes,
    discountPercentage: (await effectiveDiscountNow(branch._id))(updatedService._id),
    finalPrice: priceAfterPercent(
      updatedService.price,
      (await effectiveDiscountNow(branch._id))(updatedService._id),
    ),
    isActive: updatedService.isActive,
    priceChanged: priceChanged,
    message: priceChanged
      ? "Service updated successfully. Price change recorded in history."
      : "Service updated successfully.",
  };
};

export const deleteService = async (ownerId, branchId, serviceId) => {
  // 1. Verify owner's branch
  const branch = await verifyBranchOwnership(ownerId, branchId);

  // 2. Find existing service (using the updated findServiceById)
  const existingService = await serviceRepository.findServiceById(
    branch._id,
    serviceId,
  );
  if (!existingService) throw new Error("SERVICE_NOT_FOUND");

  // 3. Soft delete the service
  await serviceRepository.softDeleteService(serviceId);

  return {
    serviceId,
    message: "Service deleted successfully.",
  };
};

export const getServicePriceHistory = async (
  ownerId,
  branchId,
  serviceId,
  query = {},
) => {
  // 1. Verify owner's branch
  const branch = await verifyBranchOwnership(ownerId, branchId);

  // 2. Verify service belongs to this owner's branch
  const existingService = await serviceRepository.findServiceById(
    branch._id,
    serviceId,
  );
  if (!existingService) throw new Error("SERVICE_NOT_FOUND");

  // 3. Fetch history
  const result =
    await servicePriceHistoryRepository.findPriceHistoryByServiceId(serviceId, {
      page: query.page,
      limit: query.limit,
    });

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

// Only the salon owner switches a barber's availability; barbers can only see it.
// Bookings already made are not touched.
export const setBarberAvailability = async (ownerId, branchId, barberProfileId, isAvailable) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  const barber = await barberProfileRepository.findBarberProfileById(barberProfileId);
  if (!barber) throw new Error("BARBER_NOT_FOUND");
  if (!barber.currentBranchId || String(barber.currentBranchId) !== String(branch._id)) {
    throw new Error("UNAUTHORIZED");
  }

  const updated = await barberProfileRepository.setBarberAvailable(barberProfileId, isAvailable);
  return { barberProfileId: String(updated._id), isAvailable: updated.isAvailable };
};

export const setBarberUnavailability = async (
  ownerId,
  branchId,
  barberProfileId,
  payload,
) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  const barber =
    await barberProfileRepository.findBarberProfileById(barberProfileId);
  if (!barber) throw new Error("BARBER_NOT_FOUND");

  if (
    !barber.currentBranchId ||
    String(barber.currentBranchId) !== String(branch._id)
  ) {
    throw new Error("UNAUTHORIZED");
  }

  // Turn OFF unavailability (Barber is back)
  if (!payload.isUnavailable) {
    const updated = await barberProfileRepository.updateBarberUnavailability(
      barberProfileId,
      {
        unavailableFrom: null,
        unavailableTo: null,
        unavailabilityReason: null,
      },
    );

    return {
      barberProfile: updated,
      affectedBookings: [],
      message: "Barber marked as available again.",
    };
  }

  const fromDate = new Date(`${payload.unavailableFrom}T00:00:00.000Z`);
  const toDate = new Date(`${payload.unavailableTo}T00:00:00.000Z`);

  // Must be real calendar dates (2026-02-31 is refused).
  if (
    Number.isNaN(fromDate.getTime()) ||
    Number.isNaN(toDate.getTime()) ||
    fromDate.toISOString().slice(0, 10) !== payload.unavailableFrom ||
    toDate.toISOString().slice(0, 10) !== payload.unavailableTo
  ) {
    throw new Error("INVALID_DATE");
  }
  const todayKarachi = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
  }).format(new Date());
  if (payload.unavailableFrom < todayKarachi) {
    throw new Error("UNAVAILABILITY_IN_PAST");
  }
  if (toDate < fromDate) {
    throw new Error("INVALID_DATE_RANGE");
  }

  const updated = await barberProfileRepository.updateBarberUnavailability(
    barberProfileId,
    {
      unavailableFrom: fromDate,
      unavailableTo: toDate,
      unavailabilityReason: payload.reason,
    },
  );

  // Check existing bookings in that date range so owner can substitute them
  const affectedBookings =
    await bookingRepository.findActiveBookingsInDateRange(
      barber.userId,
      fromDate,
      toDate,
    );

  return {
    barberProfile: updated,
    affectedBookingsCount: affectedBookings.length,
    affectedBookings: affectedBookings.map((b) => ({
      _id: b._id,
      appointmentCode: b.appointmentCode,
      bookingDate: b.bookingDate,
      startTime: b.startTime,
      endTime: b.endTime,
      status: b.statusId?.name || "UNKNOWN",
      customer: b.customerId,
      services: b.services,
    })),
    message:
      affectedBookings.length > 0
        ? `Barber marked unavailable. ${affectedBookings.length} existing booking(s) need substitution.`
        : "Barber marked unavailable with no conflicting bookings.",
  };
};

// A minimum above the longest single break, or above the daily limit, would
// stop every barber of the salon from taking any break.
const MAX_SINGLE_BREAK_MINUTES = 60;

const assertUsableBreakPolicy = (policy) => {
  const min = policy.minBreakDuration ?? 15;
  const perDay = policy.maxBreakMinutesPerDay ?? 60;
  if (min > MAX_SINGLE_BREAK_MINUTES || min > perDay) {
    throw new Error("INVALID_BREAK_POLICY");
  }
};

// Kept for existing callers: starts a salon application (a draft) for the
// owner. The break rule is checked first, exactly as before. The salon is
// reviewed through the application routes, never published from here.
export const registerSalon = async (ownerId, payload) => {
  assertUsableBreakPolicy({
    allowBarberToggle: false,
    maxBreakMinutesPerDay: 60,
    minBreakDuration: 15,
    ...(payload.policy || {}),
  });

  const { application } = await startApplication(ownerId, payload);
  return {
    ...application,
    message: "Salon application started. Submit it for admin review.",
  };
};

export const updateSalonPolicy = async (ownerId, branchId, policyPayload) => {
  // 1. Verify ownership
  await verifyBranchOwnership(ownerId, branchId);

  // 2. Merge existing policy with new payload. The ownership lookup does not
  //    load the policy, so it is read separately to keep the untouched fields.
  const currentPolicy =
    (await branchRepository.findBranchBreakPolicy(branchId)) || {};
  const updatedPolicy = { ...currentPolicy, ...policyPayload };

  // Only checked when a break field changes, so other settings stay editable.
  if (
    policyPayload.minBreakDuration !== undefined ||
    policyPayload.maxBreakMinutesPerDay !== undefined
  ) {
    assertUsableBreakPolicy(updatedPolicy);
  }

  // 3. Update
  const updatedBranch = await branchRepository.updateBranchPolicy(
    branchId,
    updatedPolicy,
  );

  return {
    branchId: updatedBranch._id,
    policy: updatedBranch.policy,
    message: "Salon policy updated successfully.",
  };
};

export const getCategoriesByBranch = async (ownerId, branchId) => {
  // 1. Verify ownership (using existing helper)
  const branch = await verifyBranchOwnership(ownerId, branchId);

  // 2. Fetch categories
  const categories = await categoryRepository.findCategoriesByBranchId(
    branch._id,
  );

  return categories.map((c) => ({ _id: c._id, name: c.name }));
};

// The salons this owner can run: approved, not deleted. Applications that are
// still being reviewed are listed by GET /api/owner/salon-applications.
export const getOwnerSalons = async (ownerId) => {
  const salons = await salonApplicationRepository.listApprovedOwned(ownerId);

  return {
    total: salons.length,
    salons: salons.map((s) => ({
      _id: s._id,
      name: s.name,
      address: s.address,
      area: s.area,
      city: s.city,
      approvalStatus: "APPROVED",
      isOpen: s.isOpen,
      createdAt: s.createdAt,
    })),
  };
};
