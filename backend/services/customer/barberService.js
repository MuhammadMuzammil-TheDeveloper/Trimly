import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import mongoose from "mongoose";
import { assertBranchIsPublic, isBarberBranchPublic } from "./publicBranchGate.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";

export const getBranchBarbers = async (branchId, query = {}) => {
  if (!branchId) {
    const error = new Error("Salon ID is required");
    error.statusCode = 400;
    throw error;
  }

  if (!mongoose.Types.ObjectId.isValid(branchId)) {
    const error = new Error("Invalid salon ID");
    error.statusCode = 400;
    throw error;
  }

  await assertBranchIsPublic(branchId);

  const barbers = await barberProfileRepository.findBarbersByBranchId(branchId);

  return barbers;
};


export const getBarberById = async (barberId) => {
  if (!barberId) {
    const error = new Error("Barber ID is required");
    error.statusCode = 400;
    throw error;
  }

  if (!mongoose.Types.ObjectId.isValid(barberId)) {
    const error = new Error("Invalid barber ID");
    error.statusCode = 400;
    throw error;
  }

  const barber = await barberProfileRepository.findBarberById(barberId);

  if (!barber || !(await isBarberBranchPublic(barber))) {
    const error = new Error("Barber not found");
    error.statusCode = 404;
    throw error;
  }

  return barber;
};

export const getBarberSchedule = async (barberId) => {
  await getBarberById(barberId); // same ID checks and 404
  const schedules =
    await barberScheduleRepository.findBarberSchedules(barberId);
  return {
    barberId,
    schedules: schedules.map((s) => ({
      dayOfWeek: s.dayOfWeek,
      startTime: s.startTime,
      endTime: s.endTime,
      breakStart: s.breakStart ?? null,
      breakEnd: s.breakEnd ?? null,
      isWorkingDay: s.isWorkingDay,
    })),
  };
};
