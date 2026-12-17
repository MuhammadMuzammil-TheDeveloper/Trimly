import BarberLeave from "../model/barberLeaveModel.js";

export const createLeave = async (leaveData) => {
  return await BarberLeave.create(leaveData);
};

export const findLeavesByProfileId = async (barberProfileId) => {
  return await BarberLeave.find({
    barberProfileId,
    deletedAt: null,
  }).sort({ leaveDate: 1 });
};

// Leaves of one date (YYYY-MM-DD) for any of the given barber profiles.
export const findLeavesForProfilesOnDate = async (
  barberProfileIds,
  dateString,
) => {
  const dateStart = new Date(`${dateString}T00:00:00.000Z`);
  const dateEnd = new Date(dateStart.getTime() + 24 * 60 * 60 * 1000);

  return await BarberLeave.find({
    barberProfileId: { $in: barberProfileIds },
    leaveDate: { $gte: dateStart, $lt: dateEnd },
    deletedAt: null,
  }).lean();
};

export const deleteLeaveById = async (leaveId, barberProfileId) => {
  return await BarberLeave.findOneAndUpdate(
    { _id: leaveId, barberProfileId, deletedAt: null },
    { $set: { deletedAt: new Date() } },
    { new: true },
  );
};