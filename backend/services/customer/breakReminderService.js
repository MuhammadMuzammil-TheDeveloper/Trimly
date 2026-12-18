import mongoose from "mongoose";
import { isBarberBranchPublic } from "./publicBranchGate.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as barberBreakRepository from "../../repository/barberBreakRepository.js";
import * as notificationRepository from "../../repository/notificationRepository.js";
import { getKarachiNow } from "../booking/bookingFlowService.js";

const createError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// The customer asks to be told when the barber's running break is over.
export const setBreakReminder = async (customerId, barberProfileId) => {
  if (!mongoose.isValidObjectId(barberProfileId)) {
    throw createError("BARBER_NOT_FOUND", 404);
  }
  const barber =
    await barberProfileRepository.findBarberProfile(barberProfileId);
  if (!barber || !(await isBarberBranchPublic(barber))) {
    throw createError("BARBER_NOT_FOUND", 404);
  }

  const now = getKarachiNow();
  const [running] = await barberBreakRepository.findActiveBreaksForProfiles(
    [barber._id],
    now.date,
    now.time,
  );
  if (!running) throw createError("NOT_ON_BREAK", 409);

  const { created } = await notificationRepository.createNotification({
    userId: customerId,
    bookingId: running._id,
    type: "BREAK_OVER",
    title: "Barber is back",
    message: "Your barber's break is over. You can book now.",
    data: { barberProfileId: String(barber._id) },
    scheduledAt: new Date(`${now.date}T${running.endTime}:00+05:00`),
    status: "SCHEDULED",
  });

  return { endTime: running.endTime, alreadySet: !created };
};
