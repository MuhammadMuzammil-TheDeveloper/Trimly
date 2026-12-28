import { describe, it, expect, beforeEach } from "@jest/globals";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import BarberBreak from "../../model/barberBreakModel.js";
import Service from "../../model/serviceModel.js";

import {
  fetchAvailableSlots,
  fetchAvailableDates,
} from "../../services/customer/bookingDetailsService.js";
import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";

const DAYS = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

// A date 3 days ahead in Asia/Karachi (UTC+5)
const targetDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000 + 5 * 60 * 60 * 1000)
  .toISOString()
  .slice(0, 10);
const targetDay = DAYS[new Date(`${targetDate}T00:00:00.000Z`).getUTCDay()];

const id = () => new mongoose.Types.ObjectId();

const BOOKING_STATUSES = [
  "PENDING_BARBER",
  "PENDING_CUSTOMER",
  "PENDING_BARBER_APPROVAL",
  "PENDING_CUSTOMER_RESCHEDULE",
  "CONFIRMED",
  "CANCELLED",
];

let barber;
let service;
let statuses;
let customerId;

// Works 09:00-13:00 every day. `scheduleOverride` customises the target day.
const seed = async (scheduleOverride = {}) => {
  const statusDocs = await Status.insertMany(
    BOOKING_STATUSES.map((name) => ({ name, type: "BOOKING" })),
  );
  statuses = Object.fromEntries(statusDocs.map((s) => [s.name, s]));

  const branchId = id();
  await insertApprovedBranch(branchId);
  customerId = id();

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
      endTime: "13:00",
      isWorkingDay: true,
      ...(dayOfWeek === targetDay ? scheduleOverride : {}),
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

// Existing booking. `endTime` is the stored end, i.e. it already includes the buffer.
const createBooking = (statusName, startTime, endTime, extra = {}) =>
  Booking.create({
    appointmentCode: `TRM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    customerId: id(),
    barberId: barber.userId,
    branchId: barber.currentBranchId,
    statusId: statuses[statusName]._id,
    bookingDate: new Date(`${targetDate}T00:00:00.000Z`),
    startTime,
    endTime,
    services: [{ name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800,
    depositAmount: 240,
    isActive: true,
    isOffPeakBooking: false,
    ...extra,
  });

const slots = async (serviceIds = String(service._id)) =>
  (await fetchAvailableSlots(String(barber._id), targetDate, serviceIds))
    .availableSlots;

const times = (list) => list.map((s) => s.startTime);

describe("slot grid", () => {
  beforeEach(async () => {
    await seed();
  });

  it("generates a 30-minute grid for the whole shift", async () => {
    const list = await slots();

    expect(times(list)).toEqual([
      "09:00",
      "09:30",
      "10:00",
      "10:30",
      "11:00",
      "11:30",
      "12:00",
      "12:30",
    ]);
  });

  it("returns the fields the app needs plus the new additive ones", async () => {
    const result = await fetchAvailableSlots(
      String(barber._id),
      targetDate,
      String(service._id),
    );

    expect(Object.keys(result).sort()).toEqual(
      ["availableSlots", "barberId", "blockedPeriods", "bookingFlow", "branchId", "date", "durationMinutes", "services"].sort(),
    );
    expect(result.durationMinutes).toBe(30);
    expect(result.availableSlots[0]).toEqual({
      startTime: "09:00",
      endTime: "09:30",
      blockedUntil: "09:45",
      endsAfterClosing: false,
      isAvailable: true,
    });
  });

  it("uses the combined duration of several services", async () => {
    const second = await Service.create({
      branchId: service.branchId,
      categoryId: id(),
      name: "Beard trim",
      price: 400,
      durationMinutes: 20,
      isActive: true,
    });

    const result = await fetchAvailableSlots(
      String(barber._id),
      targetDate,
      `${service._id},${second._id}`,
    );

    expect(result.durationMinutes).toBe(50);
    expect(result.availableSlots[0].endTime).toBe("09:50");
    expect(result.availableSlots[0].blockedUntil).toBe("10:05");
  });
});

describe("gap rule (10 minutes)", () => {
  beforeEach(async () => {
    await seed();
  });

  it("snaps to the next grid slot when the wait is 10 minutes or less", async () => {
    // Booking blocks until 10:55, next grid slot is 11:00 (5 min wait)
    await createBooking("CONFIRMED", "10:00", "10:55");

    const list = times(await slots());

    expect(list).toContain("11:00");
    expect(list).not.toContain("10:55");
    expect(list).not.toContain("10:00");
    expect(list).not.toContain("10:30");
  });

  it("also offers the exact end time when the wait is longer than 10 minutes", async () => {
    // Booking blocks until 10:35, next grid slot is 11:00 (25 min wait)
    await createBooking("CONFIRMED", "10:00", "10:35");

    const list = times(await slots());

    expect(list).toContain("10:35");
    expect(list).toContain("11:00");
  });

  it("taking a custom slot removes the overlapping 11:00 slot", async () => {
    await createBooking("CONFIRMED", "10:00", "10:35");
    // Someone books 10:35 -> blocked until 11:20
    await createBooking("CONFIRMED", "10:35", "11:20");

    const list = times(await slots());

    expect(list).not.toContain("10:35");
    expect(list).not.toContain("11:00");
    expect(list).toContain("11:30");
  });

  it("applies the same rule after a scheduled break", async () => {
    await BarberSchedule.updateOne(
      { barberProfileId: barber._id, dayOfWeek: targetDay },
      { breakStart: "11:00", breakEnd: "11:20" },
    );

    const list = times(await slots());

    // Break ends 11:20, next grid slot is 11:30 (10 min wait): no custom slot
    expect(list).not.toContain("11:20");
    expect(list).toContain("11:30");
    expect(list).not.toContain("11:00");
  });

  it("offers the exact end of a break when the wait is longer than 10 minutes", async () => {
    await BarberSchedule.updateOne(
      { barberProfileId: barber._id, dayOfWeek: targetDay },
      { breakStart: "11:00", breakEnd: "11:15" },
    );

    const list = times(await slots());

    // Break ends 11:15, next grid slot is 11:30 (15 min wait)
    expect(list).toContain("11:15");
    expect(list).toContain("11:30");
  });
});

describe("blocking statuses", () => {
  beforeEach(async () => {
    await seed();
  });

  it.each(["CONFIRMED", "PENDING_BARBER_APPROVAL", "PENDING_CUSTOMER_RESCHEDULE"])(
    "%s blocks the slot",
    async (statusName) => {
      await createBooking(statusName, "10:00", "10:45");

      expect(times(await slots())).not.toContain("10:00");
    },
  );

  it("PENDING_BARBER blocks only while its hold is running", async () => {
    await createBooking("PENDING_BARBER", "10:00", "10:45", {
      holdExpiresAt: new Date(Date.now() + 60 * 1000),
    });
    // A live request is listed so it can be queued for, but not booked.
    const held = (await slots()).find((s) => s.startTime === "10:00");
    expect(held).toMatchObject({ isAvailable: false, canJoinQueue: true });

    await Booking.deleteMany({});
    await createBooking("PENDING_BARBER", "10:00", "10:45", {
      holdExpiresAt: new Date(Date.now() - 60 * 1000),
    });
    expect(times(await slots())).toContain("10:00");
  });

  it("CANCELLED does not block", async () => {
    await createBooking("CANCELLED", "10:00", "10:45");

    expect(times(await slots())).toContain("10:00");
  });
});

describe("barber availability rules shared by slots", () => {
  it("marks slots during a dynamic break as unavailable", async () => {
    await seed();
    await BarberBreak.create({
      barberProfileId: barber._id,
      breakDate: new Date(`${targetDate}T00:00:00.000Z`),
      startTime: "10:00",
      endTime: "10:30",
      durationMinutes: 30,
      reason: "Prayer",
    });

    const list = times((await slots()).filter((s) => s.isAvailable));

    expect(list).not.toContain("10:00");
    expect(list).toContain("09:30"); // only the buffer runs into the break
    expect(list).toContain("09:00");
    expect(list).toContain("10:30");
  });

  it("returns no slots on an owner-set leave date (previously ignored)", async () => {
    await seed();
    await BarberProfile.updateOne(
      { _id: barber._id },
      {
        unavailableFrom: new Date(`${targetDate}T00:00:00.000Z`),
        unavailableTo: new Date(`${targetDate}T00:00:00.000Z`),
      },
    );

    expect(await slots()).toEqual([]);
  });

  it("returns no slots on a non-working day", async () => {
    await seed({ isWorkingDay: false });

    expect(await slots()).toEqual([]);
  });
});

describe("closing time", () => {
  it("offers slots that run past closing and flags them", async () => {
    await seed();
    const longService = await Service.create({
      branchId: service.branchId,
      categoryId: id(),
      name: "Long treatment",
      price: 2000,
      durationMinutes: 90,
      isActive: true,
    });

    const list = await slots(String(longService._id));
    const byTime = Object.fromEntries(list.map((s) => [s.startTime, s]));

    // 12:00 + 90 = 13:30 (30 min past closing), 12:30 + 90 = 14:00 (60 min)
    expect(byTime["12:00"].endsAfterClosing).toBe(true);
    expect(byTime["12:30"].endsAfterClosing).toBe(true);
    // 11:30 + 90 = 13:00, ends exactly at closing: not flagged
    expect(byTime["11:30"].endsAfterClosing).toBe(false);
  });

  it("does not offer slots that would run more than 60 minutes past closing", async () => {
    await seed();
    const veryLong = await Service.create({
      branchId: service.branchId,
      categoryId: id(),
      name: "Full makeover",
      price: 5000,
      durationMinutes: 120,
      isActive: true,
    });

    const list = times(await slots(String(veryLong._id)));

    // 12:30 + 120 = 14:30 (90 min past closing)
    expect(list).not.toContain("12:30");
    // 12:00 + 120 = 14:00 (60 min past closing)
    expect(list).toContain("12:00");
  });
});

describe("available-dates", () => {
  it("returns plain YYYY-MM-DD strings and skips non-working days", async () => {
    await seed({ isWorkingDay: false });

    const result = await fetchAvailableDates(
      String(barber._id),
      `${service._id}`,
      7,
    );

    expect(result.durationMinutes).toBe(30);
    expect(result.availableDates.length).toBeGreaterThan(0);
    expect(
      result.availableDates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
    ).toBe(true);
    expect(result.availableDates).not.toContain(targetDate);
  });

  it("keeps listing a day that is only partly booked", async () => {
    await seed();
    await createBooking("CONFIRMED", "10:00", "10:45");

    const result = await fetchAvailableDates(
      String(barber._id),
      String(service._id),
      7,
    );

    expect(result.availableDates).toContain(targetDate);
  });

  it("accepts serviceIds with duplicates and empty entries", async () => {
    await seed();

    const result = await fetchAvailableDates(
      String(barber._id),
      `${service._id},,${service._id}`,
      3,
    );

    expect(result.durationMinutes).toBe(30);
  });
});

describe("slots shown by available-slots are accepted by booking", () => {
  it("every slot returned can be booked without an error or a queue entry", async () => {
    await seed({ breakStart: "11:00", breakEnd: "11:15" });
    // Existing bookings create custom (off-grid) slots as well
    await createBooking("CONFIRMED", "09:30", "10:05");
    await createBooking("CONFIRMED", "12:00", "12:45");

    const list = await slots();
    expect(list.length).toBeGreaterThan(0);
    // Make sure the scenario really contains off-grid slots
    expect(list.some((s) => Number(s.startTime.slice(3)) % 30 !== 0)).toBe(true);

    for (const slot of list) {
      const result = await requestBookingWithTimer(customerId, {
        barberProfileId: String(barber._id),
        serviceIds: [String(service._id)],
        date: targetDate,
        startTime: slot.startTime,
      });

      expect(result.queued).toBeUndefined();
      expect(result.status).toBe("PENDING_BARBER");
      expect(result.exceedsWorkingHours).toBe(slot.endsAfterClosing);

      // Free the slot again so the next one is checked against the same state
      await Booking.deleteOne({ _id: result.bookingId });
    }
  });

  it("slots flagged as ending after closing are accepted and stored with the flag", async () => {
    await seed();
    const longService = await Service.create({
      branchId: service.branchId,
      categoryId: id(),
      name: "Long treatment",
      price: 2000,
      durationMinutes: 90,
      isActive: true,
    });

    const list = await slots(String(longService._id));
    const flagged = list.filter((s) => s.endsAfterClosing);
    expect(flagged.length).toBeGreaterThan(0);

    for (const slot of list) {
      const result = await requestBookingWithTimer(customerId, {
        barberProfileId: String(barber._id),
        serviceIds: [String(longService._id)],
        date: targetDate,
        startTime: slot.startTime,
      });

      expect(result.status).toBe("PENDING_BARBER");
      expect(result.exceedsWorkingHours).toBe(slot.endsAfterClosing);

      const stored = await Booking.findById(result.bookingId).lean();
      expect(stored.exceedsWorkingHours).toBe(slot.endsAfterClosing);

      await Booking.deleteOne({ _id: result.bookingId });
    }
  });
});
