import BarberBreak from "../model/barberBreakModel.js";

export const createBreakRecord = async (data) => {
  return await BarberBreak.create(data);
};

export const findBreaksByDate = async (barberProfileId, dateString) => {
  const dateStart = new Date(`${dateString}T00:00:00.000Z`);
  const dateEnd = new Date(dateStart.getTime() + 24 * 60 * 60 * 1000);

  return await BarberBreak.find({
    barberProfileId,
    breakDate: { $gte: dateStart, $lt: dateEnd },
    deletedAt: null,
  }).lean();
};
// Breaks that are running right now for any of the given barber profiles.
export const findActiveBreaksForProfiles = async (
  barberProfileIds,
  dateString,
  currentTime,
) => {
  const dateStart = new Date(`${dateString}T00:00:00.000Z`);
  const dateEnd = new Date(dateStart.getTime() + 24 * 60 * 60 * 1000);

  return await BarberBreak.find({
    barberProfileId: { $in: barberProfileIds },
    breakDate: { $gte: dateStart, $lt: dateEnd },
    startTime: { $lte: currentTime },
    endTime: { $gt: currentTime },
    deletedAt: null,
  }).lean();
};

export const endBreakEarly = async (breakId, endTime, durationMinutes) => {
  return await BarberBreak.findOneAndUpdate(
    { _id: breakId, deletedAt: null },
    { $set: { endTime, durationMinutes } },
    { new: true },
  ).lean();
};

export const softDeleteBreak = async (breakId) => {
  return await BarberBreak.findOneAndUpdate(
    { _id: breakId, deletedAt: null },
    { $set: { deletedAt: new Date() } },
    { new: true },
  ).lean();
};
