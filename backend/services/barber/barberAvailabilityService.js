// backend/services/barber/barberAvailabilityService.js
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as barberLeaveRepository from "../../repository/barberLeaveRepository.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import { isBlockingStatus } from "../../config/bookingRules.js";

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

export const addTemporaryLeave = async (userId, leaveData) => {
  const profile = await barberProfileRepository.findProfileByUserId(userId);
  if (!profile) throw new Error("PROFILE_NOT_FOUND");

  const { leaveDate, startTime, endTime, reason } = leaveData;

  if (toMinutes(startTime) >= toMinutes(endTime)) {
    throw new Error("INVALID_TIME_RANGE");
  }

  // A real calendar date, today or later (Karachi).
  const day = new Date(`${leaveDate}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== leaveDate) {
    throw new Error("INVALID_LEAVE_DATE");
  }
  const todayKarachi = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
  }).format(new Date());
  if (leaveDate < todayKarachi) throw new Error("LEAVE_IN_PAST");

  // Two leaves of the same day cannot overlap.
  const sameDay = await barberLeaveRepository.findLeavesForProfilesOnDate(
    [profile._id],
    leaveDate,
  );
  if (
    sameDay.some(
      (leave) =>
        toMinutes(leave.startTime) < toMinutes(endTime) &&
        toMinutes(leave.endTime) > toMinutes(startTime),
    )
  ) {
    throw new Error("LEAVE_OVERLAP");
  }

  // A leave cannot cover a booking the barber still has to serve, including a
  // new time the barber proposed and the customer has not answered yet.
  const dateStart = day;
  const dateEnd = new Date(day.getTime() + 24 * 60 * 60 * 1000);
  const [bookings, rescheduleHolds] = await Promise.all([
    bookingRepository.findBookingsForDate(userId, dateStart, dateEnd),
    bookingRepository.findRescheduleHoldsOnDate({
      barberUserId: userId,
      dateStart,
      dateEnd,
    }),
  ]);
  const hasBooking = [...bookings, ...rescheduleHolds].some(
    (booking) =>
      booking.statusId?.name !== "COMPLETED" &&
      isBlockingStatus(booking.statusId?.name, booking.holdExpiresAt) &&
      toMinutes(booking.startTime) < toMinutes(endTime) &&
      toMinutes(booking.endTime) > toMinutes(startTime),
  );
  if (hasBooking) {
    throw new Error("LEAVE_HAS_BOOKINGS");
  }

  const leavePayload = {
    barberProfileId: profile._id,
    leaveDate: new Date(leaveDate),
    startTime,
    endTime,
    reason,
  };

  return await barberLeaveRepository.createLeave(leavePayload);
};

export const getMyLeaves = async (userId) => {
  const profile = await barberProfileRepository.findProfileByUserId(userId);
  if (!profile) throw new Error("PROFILE_NOT_FOUND");

  return await barberLeaveRepository.findLeavesByProfileId(profile._id);
};

export const removeLeave = async (userId, leaveId) => {
  const profile = await barberProfileRepository.findProfileByUserId(userId);
  if (!profile) throw new Error("PROFILE_NOT_FOUND");

  const deleted = await barberLeaveRepository.deleteLeaveById(
    leaveId,
    profile._id,
  );
  if (!deleted) throw new Error("LEAVE_NOT_FOUND");

  return deleted;
};