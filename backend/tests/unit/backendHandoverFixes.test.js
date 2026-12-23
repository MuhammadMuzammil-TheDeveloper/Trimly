// Fixes from the frontend team's list of remaining backend issues
// (P4-28 validation and salon isolation, P4-37 slot services, P4-38 risk).
import { describe, it, expect, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import Status from "../../model/statusModel.js";
import User from "../../model/userModel.js";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import { ownerSetScheduleSchema } from "../../validation/schedule/ownerScheduleValidation.js";
import { createScheduleRequestSchema } from "../../validation/schedule/scheduleRequestValidation.js";
import { ownerEditScheduleSchema, setBarberUnavailabilitySchema } from "../../validation/owner/barberManagementValidation.js";
import { addTemporaryLeave } from "../../services/barber/barberAvailabilityService.js";
import {
  setBarberUnavailability,
  getBarberBookings,
} from "../../services/owner/ownerSalonBarberService.js";
import { getBarberDailyTimeline } from "../../services/barber/barberDashboardService.js";

const id = () => new mongoose.Types.ObjectId();
const dayString = (offset) =>
  new Date(Date.now() + 5 * 3600 * 1000 + offset * 86400000).toISOString().slice(0, 10);
const errorOf = (promise) => promise.then(() => null, (e) => e);

const day = (over = {}) => ({
  dayOfWeek: "MONDAY", startTime: "09:00", endTime: "18:00", isWorkingDay: true, ...over,
});

describe("owner and barber weekly schedule validation (P4-28)", () => {
  const schemas = {
    ownerSet: (schedule) => ownerSetScheduleSchema.validate({ branchId: "a".repeat(24), schedule }).error,
    ownerEdit: (schedule) => ownerEditScheduleSchema.validate({ branchId: "a".repeat(24), schedule }).error,
    request: (schedule) => createScheduleRequestSchema.validate({ schedule }).error,
  };

  for (const [name, check] of Object.entries(schemas)) {
    it(`${name}: accepts a normal week, one-digit hours and a day off`, () => {
      expect(check([day(), day({ dayOfWeek: "TUESDAY", startTime: "9:00", endTime: "10:30" })])).toBeUndefined();
      expect(check([day({ dayOfWeek: "SUNDAY", isWorkingDay: false, startTime: "00:00", endTime: "00:00" })])).toBeUndefined();
    });

    it(`${name}: refuses an end time that is not after the start time`, () => {
      expect(check([day({ startTime: "18:00", endTime: "09:00" })]).message).toMatch(/end time must be after start time/);
      expect(check([day({ startTime: "09:00", endTime: "09:00" })])).toBeDefined();
      // "10:00" is later than "9:00" even though it sorts earlier as text.
      expect(check([day({ startTime: "10:00", endTime: "9:00" })])).toBeDefined();
    });

    it(`${name}: refuses the same weekday twice`, () => {
      expect(check([day(), day({ startTime: "10:00" })]).message).toMatch(/more than once/);
    });
  }
});

describe("owner routes accept the branchId they need (P4-28)", () => {
  const branchId = "a".repeat(24);
  const schedule = [day()];

  it("accepts branchId on schedule create, schedule edit and unavailability, and requires it", () => {
    expect(ownerSetScheduleSchema.validate({ branchId, schedule }).error).toBeUndefined();
    expect(ownerEditScheduleSchema.validate({ branchId, schedule }).error).toBeUndefined();
    expect(setBarberUnavailabilitySchema.validate({ branchId, isUnavailable: false }).error).toBeUndefined();

    expect(ownerSetScheduleSchema.validate({ schedule }).error.message).toMatch(/Branch ID is required/);
    expect(ownerEditScheduleSchema.validate({ schedule }).error.message).toMatch(/Branch ID is required/);
    expect(setBarberUnavailabilitySchema.validate({ isUnavailable: false }).error.message).toMatch(/Branch ID is required/);
    expect(ownerSetScheduleSchema.validate({ branchId: "bad", schedule }).error.message).toMatch(/Invalid Branch ID/);
  });
});

describe("leave validation and salon isolation (P4-28)", () => {
  let ownerId;
  let branchId;
  let otherBranchId;
  let profile;

  beforeEach(async () => {
    ownerId = id();
    branchId = id();
    otherBranchId = id();
    await insertApprovedBranch(branchId, { ownerId });
    await insertApprovedBranch(otherBranchId, { ownerId: id() });
    const userId = id();
    await User.collection.insertOne({
      _id: userId, name: "Barber", email: `${userId}@t.local`, phone: String(userId).slice(-11), deletedAt: null,
    });
    profile = await BarberProfile.create({ userId, currentBranchId: branchId, isAvailable: true });
  });

  it("refuses a past or impossible temporary leave date and overlapping leaves", async () => {
    const leave = (over) => addTemporaryLeave(profile.userId, { leaveDate: dayString(5), startTime: "10:00", endTime: "12:00", reason: "Errand", ...over });

    expect((await errorOf(leave({ leaveDate: dayString(-1) }))).message).toBe("LEAVE_IN_PAST");
    expect((await errorOf(leave({ leaveDate: "2027-02-31" }))).message).toBe("INVALID_LEAVE_DATE");

    expect(await leave()).toMatchObject({ startTime: "10:00" });
    expect((await errorOf(leave({ startTime: "11:00", endTime: "13:00" }))).message).toBe("LEAVE_OVERLAP");
    expect((await errorOf(leave({ startTime: "09:00", endTime: "10:30" }))).message).toBe("LEAVE_OVERLAP");
    // Touching leaves, another day, and today are fine.
    expect(await leave({ startTime: "12:00", endTime: "13:00" })).toBeTruthy();
    expect(await leave({ leaveDate: dayString(6) })).toBeTruthy();
    expect(await leave({ leaveDate: dayString(0), startTime: "23:00", endTime: "23:30" })).toBeTruthy();
  });

  it("compares leave times as times, not as text", async () => {
    const error = await errorOf(addTemporaryLeave(profile.userId, { leaveDate: dayString(5), startTime: "10:00", endTime: "9:00", reason: "Bad" }));
    expect(error.message).toBe("INVALID_TIME_RANGE");
  });

  it("refuses a salon unavailability that starts in the past or is not a real date", async () => {
    const mark = (over) =>
      setBarberUnavailability(ownerId, branchId, profile._id, {
        isUnavailable: true, unavailableFrom: dayString(2), unavailableTo: dayString(4), reason: "Sick", ...over,
      });

    expect((await errorOf(mark({ unavailableFrom: dayString(-2), unavailableTo: dayString(1) }))).message).toBe("UNAVAILABILITY_IN_PAST");
    expect((await errorOf(mark({ unavailableFrom: "2027-02-30" }))).message).toBe("INVALID_DATE");
    expect((await errorOf(mark({ unavailableFrom: dayString(5), unavailableTo: dayString(3) }))).message).toBe("INVALID_DATE_RANGE");
    expect((await BarberProfile.findById(profile._id)).unavailableFrom).toBeNull();

    await mark({ unavailableFrom: dayString(0), unavailableTo: dayString(1) });
    expect((await BarberProfile.findById(profile._id)).unavailableFrom).not.toBeNull();
  });

  it("shows an owner only the barber's bookings made at their own salon", async () => {
    const confirmed = await Status.create({ name: "CONFIRMED", type: "BOOKING" });
    const booking = (branch, code) =>
      Booking.collection.insertOne({
        _id: id(), customerId: id(), barberId: profile.userId, branchId: branch, statusId: confirmed._id,
        bookingDate: new Date(`${dayString(3)}T00:00:00.000Z`), startTime: "10:00", endTime: "10:30",
        services: [], appointmentCode: code, totalAmount: 500, depositAmount: 150, deletedAt: null,
      });
    await booking(otherBranchId, "OLD-SALON");
    await booking(branchId, "THIS-SALON");

    const history = await getBarberBookings(ownerId, branchId, profile._id, {});

    expect(history.total).toBe(1);
    expect(history.bookings.map((b) => b.appointmentCode)).toEqual(["THIS-SALON"]);
  });
});

describe("barber timeline risk information (P4-38)", () => {
  it("returns risk factors, and null (not LOW) when nothing could be calculated", async () => {
    const statuses = {};
    for (const name of ["CONFIRMED", "COMPLETED", "NO_SHOW", "CANCELLED"]) {
      statuses[name] = await Status.create({ name, type: "BOOKING" });
    }
    const barberUser = id();
    const branch = id();
    await User.collection.insertOne({ _id: barberUser, name: "B", email: "b@t.local", phone: "03000000077", deletedAt: null });
    const barberProfile = await BarberProfile.create({ userId: barberUser, currentBranchId: branch, isAvailable: true });
    const date = dayString(3);
    const weekday = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"][new Date(`${date}T00:00:00.000Z`).getUTCDay()];
    await BarberSchedule.create({ barberProfileId: barberProfile._id, dayOfWeek: weekday, startTime: "09:00", endTime: "18:00", isWorkingDay: true });

    const customer = id();
    await User.collection.insertOne({ _id: customer, name: "Customer", email: "c@t.local", phone: "03000000078", loyaltyPoints: 0, deletedAt: null });
    const insert = (customerId, statusId, startTime, endTime) =>
      Booking.collection.insertOne({
        _id: id(), customerId, barberId: barberUser, branchId: branch, statusId,
        bookingDate: new Date(`${date}T00:00:00.000Z`), startTime, endTime, services: [{ name: "Cut" }], deletedAt: null,
      });
    await insert(customer, statuses.CONFIRMED._id, "10:00", "10:30");
    await insert(null, statuses.CONFIRMED._id, "12:00", "12:30"); // customer account missing
    for (let i = 0; i < 2; i += 1) {
      await Booking.collection.insertOne({
        _id: id(), customerId: customer, barberId: barberUser, branchId: branch, statusId: statuses.NO_SHOW._id,
        bookingDate: new Date(`${dayString(-10 - i)}T00:00:00.000Z`), startTime: "10:00", endTime: "10:30", services: [], deletedAt: null,
      });
    }

    const { timeline } = await getBarberDailyTimeline(barberUser, date);
    const rows = timeline.filter((e) => e.bookingId);

    expect(rows).toHaveLength(2);
    const known = rows.find((r) => r.riskLevel !== null);
    expect(known.riskFactors).toMatchObject({ noShows: 2 });
    expect(known.riskScore).toBeGreaterThan(0);
    const missing = rows.find((r) => r.riskLevel === null);
    expect(missing).toMatchObject({ riskScore: null, riskLevel: null, riskFactors: null });
  });
});
