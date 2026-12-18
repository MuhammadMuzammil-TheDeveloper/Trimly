import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Branch from "../../model/branchModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import BarberBreak from "../../model/barberBreakModel.js";
import Service from "../../model/serviceModel.js";
import "../../model/userModel.js"; // the barbers list populates userId

import {
  takeBreak,
  getActiveBreak,
  endBreak,
  getTodayBreaks,
  cancelBreak,
} from "../../services/barber/barberBreakService.js";
import { fetchAvailableSlots, fetchSalonBarbers } from "../../services/customer/bookingDetailsService.js";
import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";
import { getBarberAvailabilityStatus } from "../../services/customer/barberAvailabilityStatusService.js";

const DAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

// "Now" is fixed to Monday 2030-06-10 10:00 in Asia/Karachi (05:00 UTC).
const TODAY = "2030-06-10";
const at = (hhmmUtc) => new Date(`${TODAY}T${hhmmUtc}:00.000Z`);
const id = () => new mongoose.Types.ObjectId();

const STATUS_NAMES = [
  "PENDING_BARBER",
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];

let barber;
let branchId;
let statuses;
let service;

const seed = async ({ policy } = {}) => {
  const docs = await Status.insertMany(
    STATUS_NAMES.map((name) => ({ name, type: "BOOKING" })),
  );
  statuses = Object.fromEntries(docs.map((s) => [s.name, s]));

  branchId = id();
  // Raw insert: only the policy matters here, the rest of the branch is not needed.
  await Branch.collection.insertOne({
    _id: branchId,
    approvalStatus: "APPROVED",
    deletedAt: null,
    policy: policy ?? { maxBreakMinutesPerDay: 60, minBreakDuration: 15 },
  });

  barber = await BarberProfile.create({
    userId: id(),
    currentBranchId: branchId,
    isAvailable: true,
  });

  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: barber._id,
      dayOfWeek,
      startTime: "09:00",
      endTime: "17:00",
      isWorkingDay: true,
    })),
  );

  service = await Service.create({
    branchId,
    categoryId: id(),
    name: "Haircut",
    price: 800,
    durationMinutes: 30,
    isActive: true,
  });
};

const createBooking = (statusName, startTime, endTime, extra = {}) =>
  Booking.create({
    appointmentCode: `TRM-${Math.random().toString(36).slice(2, 10)}`,
    customerId: id(),
    barberId: barber.userId,
    branchId,
    statusId: statuses[statusName]._id,
    bookingDate: new Date(`${TODAY}T00:00:00.000Z`),
    startTime,
    endTime,
    services: [{ name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800,
    depositAmount: 240,
    isActive: true,
    isOffPeakBooking: false,
    ...extra,
  });

const expectCode = async (promise, code) => {
  let error;
  try {
    await promise;
  } catch (e) {
    error = e;
  }
  expect(error?.message).toBe(code);
  return error;
};

beforeEach(() => {
  // Socket.IO is not started in unit tests; the break must still succeed
  // and the failed broadcast is only logged, so keep that log out of the output.
  jest.spyOn(console, "error").mockImplementation(() => {});

  // Only the clock is faked; timers must keep working for the database driver.
  jest.useFakeTimers({
    now: at("05:00"),
    doNotFake: [
      "hrtime",
      "nextTick",
      "performance",
      "queueMicrotask",
      "setImmediate",
      "clearImmediate",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("taking a break", () => {
  beforeEach(async () => {
    await seed();
  });

  it("starts a break now and reports it as active", async () => {
    const result = await takeBreak(barber.userId, {
      durationMinutes: 30,
      reason: "Prayer",
    });

    expect(result.startTime).toBe("10:00");
    expect(result.endTime).toBe("10:30");

    const active = await getActiveBreak(barber.userId);
    expect(active.reason).toBe("Prayer");
  });

  it("rejects a second break while one is running", async () => {
    await takeBreak(barber.userId, { durationMinutes: 15, reason: "Tea" });

    await expectCode(
      takeBreak(barber.userId, { durationMinutes: 15, reason: "Tea again" }),
      "ALREADY_ON_BREAK",
    );
  });

  it("enforces the daily limit", async () => {
    await takeBreak(barber.userId, { durationMinutes: 45, reason: "Lunch" });

    const error = await expectCode(
      takeBreak(barber.userId, { durationMinutes: 30, reason: "More" }),
      "BREAK_LIMIT_EXCEEDED",
    );
    expect(error.details).toEqual({ used: 45, limit: 60 });
  });
});

describe("owner break policy", () => {
  it("uses the salon's minimum duration", async () => {
    await seed({ policy: { maxBreakMinutesPerDay: 60, minBreakDuration: 30 } });

    const error = await expectCode(
      takeBreak(barber.userId, { durationMinutes: 20, reason: "Short" }),
      "INVALID_DURATION",
    );
    expect(error.details).toEqual({ min: 30, max: 60 });
  });

  it("uses the salon's daily limit instead of the barber's default", async () => {
    await seed({ policy: { maxBreakMinutesPerDay: 45, minBreakDuration: 15 } });

    await expectCode(
      takeBreak(barber.userId, { durationMinutes: 50, reason: "Long" }),
      "BREAK_LIMIT_EXCEEDED",
    );
    const ok = await takeBreak(barber.userId, {
      durationMinutes: 45,
      reason: "Fits",
    });
    expect(ok.endTime).toBe("10:45");
  });
});

describe("break versus existing bookings", () => {
  beforeEach(async () => {
    await seed();
  });

  it("is blocked by a confirmed booking later today", async () => {
    await createBooking("CONFIRMED", "10:15", "11:00");

    const error = await expectCode(
      takeBreak(barber.userId, { durationMinutes: 30, reason: "Prayer" }),
      "BREAK_CONFLICTS_WITH_BOOKING",
    );
    expect(error.details).toEqual({ startTime: "10:15", endTime: "11:00" });
    expect(await BarberBreak.countDocuments({})).toBe(0);
  });

  it("is blocked by a booking waiting for the barber while its hold runs", async () => {
    await createBooking("PENDING_BARBER", "10:15", "11:00", {
      holdExpiresAt: new Date(Date.now() + 60 * 1000),
    });

    await expectCode(
      takeBreak(barber.userId, { durationMinutes: 30, reason: "Prayer" }),
      "BREAK_CONFLICTS_WITH_BOOKING",
    );
  });

  it("is blocked by a booking that is running right now", async () => {
    await createBooking("IN_PROGRESS", "09:30", "10:30");

    await expectCode(
      takeBreak(barber.userId, { durationMinutes: 15, reason: "Tea" }),
      "ACTIVE_BOOKING_EXISTS",
    );
  });

  it("is not blocked by an expired hold or a cancelled booking", async () => {
    await createBooking("PENDING_BARBER", "10:15", "11:00", {
      holdExpiresAt: new Date(Date.now() - 60 * 1000),
    });
    await createBooking("CANCELLED", "10:00", "10:45");

    const result = await takeBreak(barber.userId, {
      durationMinutes: 30,
      reason: "Prayer",
    });
    expect(result.endTime).toBe("10:30");
  });

  it("is allowed when the next booking starts exactly when the break ends", async () => {
    await createBooking("CONFIRMED", "10:30", "11:15");

    const result = await takeBreak(barber.userId, {
      durationMinutes: 30,
      reason: "Prayer",
    });
    expect(result.endTime).toBe("10:30");
  });

  it("does not look at bookings of other days", async () => {
    await createBooking("CONFIRMED", "10:15", "11:00", {
      bookingDate: new Date("2030-06-11T00:00:00.000Z"),
    });

    const result = await takeBreak(barber.userId, {
      durationMinutes: 30,
      reason: "Prayer",
    });
    expect(result.startTime).toBe("10:00");
  });
});

describe("ending a break early", () => {
  beforeEach(async () => {
    await seed();
  });

  it("shortens the break to now and frees the rest of the daily limit", async () => {
    await takeBreak(barber.userId, { durationMinutes: 45, reason: "Lunch" });

    jest.setSystemTime(at("05:20")); // 10:20 Karachi
    const result = await endBreak(barber.userId);

    expect(result.endedAt).toBe("10:20");
    expect(result.usedMinutes).toBe(20);
    expect(await getActiveBreak(barber.userId)).toBeNull();

    // 20 of 60 minutes used, so another 40-minute break fits.
    const next = await takeBreak(barber.userId, {
      durationMinutes: 40,
      reason: "Second",
    });
    expect(next.startTime).toBe("10:20");
  });

  it("drops a break that is ended in the same minute", async () => {
    await takeBreak(barber.userId, { durationMinutes: 30, reason: "Oops" });

    await endBreak(barber.userId);

    expect(await BarberBreak.countDocuments({ deletedAt: null })).toBe(0);
  });

  it("fails when there is no break running", async () => {
    await expectCode(endBreak(barber.userId), "NO_ACTIVE_BREAK");
  });
});

describe("what customers see", () => {
  beforeEach(async () => {
    await seed();
  });

  it("returns the break with its reason next to the slots", async () => {
    await takeBreak(barber.userId, { durationMinutes: 30, reason: "Prayer" });

    const result = await fetchAvailableSlots(
      String(barber._id),
      TODAY,
      String(service._id),
    );

    expect(result.blockedPeriods).toEqual([
      {
        type: "BREAK",
        kind: "BARBER_BREAK",
        startTime: "10:00",
        endTime: "10:30",
        reason: "Prayer",
      },
    ]);
    const times = result.availableSlots.map((s) => s.startTime);
    expect(times).not.toContain("10:00");
    expect(times).toContain("10:30");
  });

  it("lists the weekly scheduled break as a blocked period too", async () => {
    await BarberSchedule.updateOne(
      { barberProfileId: barber._id, dayOfWeek: "MONDAY" },
      { breakStart: "13:00", breakEnd: "14:00" },
    );

    const result = await fetchAvailableSlots(
      String(barber._id),
      TODAY,
      String(service._id),
    );

    expect(result.blockedPeriods).toEqual([
      {
        type: "BREAK",
        kind: "SCHEDULED",
        startTime: "13:00",
        endTime: "14:00",
        reason: "Scheduled break",
      },
    ]);
  });

  it("availability-status shows ON_BREAK with reason and end time", async () => {
    await takeBreak(barber.userId, { durationMinutes: 30, reason: "Prayer" });

    const status = await getBarberAvailabilityStatus(String(barber._id));

    expect(status.status).toBe("ON_BREAK");
    expect(status.isAvailable).toBe(false);
    expect(status.reason).toBe("Prayer");
    expect(status.endsAt).toBe("10:30");
  });

  it("availability-status is AVAILABLE again once the break is over", async () => {
    await takeBreak(barber.userId, { durationMinutes: 30, reason: "Prayer" });

    jest.setSystemTime(at("05:31")); // 10:31 Karachi
    const status = await getBarberAvailabilityStatus(String(barber._id));

    expect(status.status).toBe("AVAILABLE");
  });

  it("the salon barbers list marks the barber who is on a break", async () => {
    await takeBreak(barber.userId, { durationMinutes: 30, reason: "Prayer" });

    const list = await fetchSalonBarbers(String(branchId));

    expect(list).toHaveLength(1);
    expect(list[0].currentBreak).toEqual({
      startTime: "10:00",
      endTime: "10:30",
      reason: "Prayer",
    });
  });

  it("the salon barbers list has no break info for a barber who is not on break", async () => {
    const list = await fetchSalonBarbers(String(branchId));

    expect(list[0].currentBreak).toBeNull();
  });
});

describe("breaks booked for later today", () => {
  beforeEach(async () => {
    await seed();
  });

  const later = (startTime, durationMinutes = 30) =>
    takeBreak(barber.userId, { startTime, durationMinutes, reason: "Prayer" });

  const slotAt = async (time, serviceId = service._id) => {
    const result = await fetchAvailableSlots(String(barber._id), TODAY, String(serviceId));
    return result.availableSlots.find((s) => s.startTime === time);
  };

  it("books a break at a later time without making the barber busy now", async () => {
    const result = await later("15:00");

    expect(result.startTime).toBe("15:00");
    expect(result.endTime).toBe("15:30");
    expect(await getActiveBreak(barber.userId)).toBeNull();
  });

  it("reserves the minutes and returns them when cancelled", async () => {
    const first = await later("15:00", 45);
    await expectCode(later("16:00", 30), "BREAK_LIMIT_EXCEEDED");

    await cancelBreak(barber.userId, first._id);

    const today = await getTodayBreaks(barber.userId);
    expect(today).toEqual({ limitMinutes: 60, usedMinutes: 0, breaks: [] });
  });

  it("lists breaks with their state", async () => {
    await takeBreak(barber.userId, { durationMinutes: 15, reason: "Tea" });
    await later("15:00");

    const today = await getTodayBreaks(barber.userId);

    expect(today.usedMinutes).toBe(45);
    expect(today.breaks.map((b) => b.status)).toEqual(["ACTIVE", "UPCOMING"]);
  });

  it("refuses overlapping breaks and past times", async () => {
    await later("15:00");

    await expectCode(later("15:15", 15), "BREAK_OVERLAP");
    await expectCode(later("09:30"), "BREAK_IN_PAST");
  });

  it("refuses a break outside duty hours or on an off day", async () => {
    await expectCode(later("16:45"), "OUTSIDE_WORKING_HOURS");

    await BarberSchedule.updateMany({}, { isWorkingDay: false });
    await expectCode(later("15:00"), "NOT_WORKING_TODAY");
  });

  it("allows a later break while a service is in progress", async () => {
    await createBooking("IN_PROGRESS", "09:30", "10:15");

    expect((await later("15:00")).startTime).toBe("15:00");
  });

  it("keeps an immediate break blocked until an overdue booking is completed", async () => {
    const booking = await createBooking("CONFIRMED", "09:00", "09:45");
    const takeNow = () =>
      takeBreak(barber.userId, { durationMinutes: 15, reason: "Tea" });

    await expectCode(takeNow(), "ACTIVE_BOOKING_EXISTS");

    await Booking.updateOne({ _id: booking._id }, { statusId: statuses.COMPLETED._id });
    expect((await takeNow()).startTime).toBe("10:00");
  });

  it("lets a break start when the service ends, inside the buffer", async () => {
    await createBooking("CONFIRMED", "14:30", "15:15");

    expect((await later("15:00")).startTime).toBe("15:00");
  });

  it("offers a slot whose service ends exactly when the break starts, and accepts it", async () => {
    await later("11:00");

    expect((await slotAt("10:30")).isAvailable).toBe(true);
    const booked = await requestBookingWithTimer(String(id()), {
      barberProfileId: String(barber._id),
      serviceIds: [String(service._id)],
      date: TODAY,
      startTime: "10:30",
    });
    expect(booked.status).toBe("PENDING_BARBER");
  });

  it("shows overlapping slots as unavailable with the reason", async () => {
    await later("11:00");
    const long = await Service.create({
      branchId,
      categoryId: id(),
      name: "Beard and cut",
      price: 1200,
      durationMinutes: 45,
      isActive: true,
    });

    const before = await slotAt("10:30", long._id);
    expect(before.isAvailable).toBe(false);
    expect(before.unavailableReason).toBe("BARBER_ON_BREAK");
    expect(before.message).toContain("45 min");

    const during = await slotAt("11:00");
    expect(during.message).toBe("Barber is on break (Prayer) until 11:30.");
    expect((await slotAt("11:30")).isAvailable).toBe(true);
  });
});
