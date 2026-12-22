import ScheduleUpdateRequest from "../model/scheduleUpdateRequestModel.js";
import BarberSchedule from "../model/barberScheduleModel.js";
import Status from "../model/statusModel.js";

export const createRequest = async (data) => {
  return await ScheduleUpdateRequest.create(data);
};

export const findPendingRequestByBarber = async (barberProfileId) => {
  const pendingStatus = await Status.findOne({
    name: "PENDING_OWNER_APPROVAL",
    type: "SCHEDULE_REQUEST",
  });

  if (!pendingStatus) {
    throw new Error("PENDING_REQUEST_STATUS_NOT_FOUND");
  }

  return await ScheduleUpdateRequest.findOne({
    barberProfileId,
    overallStatusId: pendingStatus._id,
    deletedAt: null,
  });
};

export const findRequestsByBarber = async (barberProfileId) => {
  return await ScheduleUpdateRequest.find({
    barberProfileId,
    deletedAt: null,
  })
    .populate("overallStatusId", "name")
    .populate("requestedChanges.statusId", "name")
    .sort({ createdAt: -1 });
};

// Requests of one salon that still wait for the owner, oldest first.
export const findPendingRequestsByBranch = async (branchId) => {
  const pendingStatus = await Status.findOne({
    name: "PENDING_OWNER_APPROVAL",
    type: "SCHEDULE_REQUEST",
  });
  if (!pendingStatus) return [];

  return await ScheduleUpdateRequest.find({
    branchId,
    overallStatusId: pendingStatus._id,
    deletedAt: null,
  })
    .populate({
      path: "barberProfileId",
      select: "userId",
      populate: { path: "userId", select: "name phone profilePhoto" },
    })
    .populate("requestedChanges.statusId", "name")
    .sort({ createdAt: 1 })
    .lean();
};

export const findRequestById = async (requestId) => {
  return await ScheduleUpdateRequest.findOne({
    _id: requestId,
    deletedAt: null,
  })
    .populate("overallStatusId", "name")
    .populate("requestedChanges.statusId", "name");
};

export const saveRequest = async (request) => {
  return await request.save();
};

export const findExpiredRequests = async (cutoffDate) => {
  const pendingStatus = await Status.findOne({
    name: "PENDING_OWNER_APPROVAL",
    type: "SCHEDULE_REQUEST",
  });

  if (!pendingStatus) {
    throw new Error("PENDING_REQUEST_STATUS_NOT_FOUND");
  }

  return await ScheduleUpdateRequest.find({
    overallStatusId: pendingStatus._id,
    createdAt: { $lt: cutoffDate },
    deletedAt: null,
  });
};

export const findReadyToApplyRequests = async (currentDate) => {
  const approvedStatuses = await Status.find({
    type: "SCHEDULE_REQUEST",
    name: { $in: ["FULLY_APPROVED", "PARTIALLY_APPROVED"] },
  });

  return await ScheduleUpdateRequest.find({
    overallStatusId: { $in: approvedStatuses.map((s) => s._id) },
    effectiveDate: { $lte: currentDate },
    deletedAt: null,
  });
};

export const upsertBarberSchedule = async (barberProfileId, dayData) => {
  return await BarberSchedule.findOneAndUpdate(
    {
      barberProfileId,
      dayOfWeek: dayData.dayOfWeek,
    },
    { $set: dayData },
    { upsert: true, returnDocument: "after" },
  );
};

export const findActiveRequestByBarber = async (barberProfileId, activeStatusIds) => {
  return await ScheduleUpdateRequest.findOne({
    barberProfileId,
    deletedAt: null,
    overallStatusId: { $in: activeStatusIds },
  });
};