import mongoose from "mongoose";
import BarberProfile from "../../model/barberProfileModel.js";
import Branch from "../../model/branchModel.js";
import { isBranchApproved } from "../../config/branchVisibility.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";

export const getScheduleByOwner = async (
  ownerId,
  branchId,
  barberProfileId,
) => {
  const barberProfile = await BarberProfile.findById(barberProfileId);
  if (!barberProfile) throw new Error("NOT_FOUND");

  // Verify barber belongs to the passed branch
  if (String(barberProfile.currentBranchId) !== String(branchId)) {
    throw new Error("UNAUTHORIZED");
  }

  // Verify branch belongs to the owner
  const branch = await Branch.findById(branchId);
  if (!branch || String(branch.ownerId) !== String(ownerId)) {
    throw new Error("UNAUTHORIZED");
  }
  if (!isBranchApproved(branch)) throw new Error("BRANCH_NOT_APPROVED");

  return await barberScheduleRepository.findScheduleByProfileId(
    barberProfileId,
  );
};

export const setBarberScheduleByOwner = async (
  ownerId,
  branchId,
  barberProfileId,
  scheduleArray,
) => {
  // 1. Verify ownership
  const barberProfile = await BarberProfile.findById(barberProfileId);
  if (!barberProfile) throw new Error("NOT_FOUND");

  // Verify barber belongs to the passed branch
  if (String(barberProfile.currentBranchId) !== String(branchId)) {
    throw new Error("UNAUTHORIZED");
  }

  // Verify branch belongs to the owner
  const branch = await Branch.findById(branchId);
  if (!branch || String(branch.ownerId) !== String(ownerId)) {
    throw new Error("UNAUTHORIZED");
  }
  if (!isBranchApproved(branch)) throw new Error("BRANCH_NOT_APPROVED");

  // 2. Update Schedule
  const updatedDays = [];
  for (const dayData of scheduleArray) {
    if (
      (dayData.breakStart && !dayData.breakEnd) ||
      (!dayData.breakStart && dayData.breakEnd)
    ) {
      throw new Error("INVALID_SCHEDULE");
    }

    const updated = await barberScheduleRepository.updateSchedule(
      barberProfileId,
      dayData.dayOfWeek,
      dayData,
    );
    updatedDays.push(updated);
  }

  return updatedDays;
};