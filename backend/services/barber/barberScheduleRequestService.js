import mongoose from "mongoose";
import * as requestRepo from "../../repository/scheduleUpdateRequestRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as branchRepository from "../../repository/branchRepository.js";
import Status from "../../model/statusModel.js";


export const createScheduleRequest = async (userId, scheduleData) => {
  const profile = await barberProfileRepository.findProfileByUserId(userId);

  if (!profile) {
    throw new Error("PROFILE_NOT_FOUND");
  }

  console.log("Profile ID:", profile._id);
  console.log("Current Branch ID:", profile.currentBranchId);

  if (!profile.currentBranchId) {
    throw new Error("BARBER_BRANCH_NOT_ASSIGNED");
  }

  const existing = await requestRepo.findPendingRequestByBarber(
    profile._id
  );

  if (existing) {
    throw new Error("PENDING_REQUEST_EXISTS");
  }

  // An owner who works as a barber in their own salon does not approve their own hours.
  const branch = await branchRepository.findBranchById(
    profile.currentBranchId._id ?? profile.currentBranchId,
  );
  const ownSalon = !!branch && String(branch.ownerId?._id ?? branch.ownerId) === String(userId);

  const dayStatus = await Status.findOne({
    name: ownSalon ? "APPROVED" : "PENDING",
    type: "SCHEDULE_DAY",
  });

  const overallStatus = await Status.findOne({
    name: ownSalon ? "FULLY_APPROVED" : "PENDING_OWNER_APPROVAL",
    type: "SCHEDULE_REQUEST",
  });

  if (!dayStatus) {
    throw new Error("PENDING_DAY_STATUS_NOT_FOUND");
  }

  if (!overallStatus) {
    throw new Error("PENDING_REQUEST_STATUS_NOT_FOUND");
  }

  const requestedChanges = scheduleData.map((day) => ({
    ...day,
    statusId: dayStatus._id,
  }));

  const effectiveDate = new Date();
  effectiveDate.setDate(effectiveDate.getDate() + 7);

  const request = await requestRepo.createRequest({
    barberProfileId: profile._id,
    branchId: profile.currentBranchId,
    requestedChanges,
    overallStatusId: overallStatus._id,
    effectiveDate,
    ...(ownSalon && { reviewedBy: userId, reviewedAt: new Date() }),
  });

  return request;
};


export const ownerReviewRequest = async (
  ownerUserId,
  requestId,
  approvedDays = [],
  rejectedDays = [],
  branchId,
) => {
  const request = await requestRepo.findRequestById(requestId);
  if (!request) throw new Error("REQUEST_NOT_FOUND");
  // The owner was verified for this salon; the request must belong to it.
  if (!branchId || String(request.branchId) !== String(branchId))
    throw new Error("UNAUTHORIZED");
  if (request.overallStatusId.name !== "PENDING_OWNER_APPROVAL")
    throw new Error("ALREADY_REVIEWED");

  // Only days of this request, and no day both approved and rejected.
  const requested = new Set(request.requestedChanges.map((day) => day.dayOfWeek));
  const chosen = [...approvedDays, ...rejectedDays];
  if (
    chosen.some((day) => !requested.has(day)) ||
    approvedDays.some((day) => rejectedDays.includes(day))
  ) {
    throw new Error("INVALID_DAYS");
  }

  const approvedDayStatus = await Status.findOne({
    name: "APPROVED",
    type: "SCHEDULE_DAY",
  });
  const rejectedDayStatus = await Status.findOne({
    name: "REJECTED",
    type: "SCHEDULE_DAY",
  });

  let approvedCount = 0;
  let rejectedCount = 0;

  request.requestedChanges.forEach((day) => {
    if (approvedDays.includes(day.dayOfWeek)) {
      day.statusId = approvedDayStatus._id;
      approvedCount++;
    } else if (rejectedDays.includes(day.dayOfWeek)) {
      day.statusId = rejectedDayStatus._id;
      rejectedCount++;
    }
  });

  let newOverallStatusName;
  if (approvedCount === request.requestedChanges.length)
    newOverallStatusName = "FULLY_APPROVED";
  else if (rejectedCount === request.requestedChanges.length)
    newOverallStatusName = "REJECTED";
  else newOverallStatusName = "PARTIALLY_APPROVED";

  const newOverallStatus = await Status.findOne({
    name: newOverallStatusName,
    type: "SCHEDULE_REQUEST",
  });

  request.overallStatusId = newOverallStatus._id;
  request.reviewedBy = ownerUserId;
  request.reviewedAt = new Date();

  await requestRepo.saveRequest(request);
  return request;
};

export const getBarberRequests = async (userId) => {
  const profile = await barberProfileRepository.findProfileByUserId(userId);
  if (!profile) throw new Error("PROFILE_NOT_FOUND");
  return await requestRepo.findRequestsByBarber(profile._id);
};