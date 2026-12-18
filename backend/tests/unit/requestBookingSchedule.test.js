import { describe, it, expect, beforeEach } from "@jest/globals";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import Service from "../../model/serviceModel.js";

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

let barber;
let service;
let customerId;

// Weekly schedule: 09:00-13:00 every day. `overrideForTarget` customises the target day.
const seed = async (overrideForTarget = {}) => {
  await Status.insertMany([{ name: "PENDING_BARBER", type: "BOOKING" }]);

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
      ...(dayOfWeek === targetDay ? overrideForTarget : {}),
    })),
  );

  // 30 min service -> booking end = start + 30 + 15 buffer
  service = await Service.create({
    branchId,
    categoryId: id(),
    name: "Haircut",
    price: 800,
    durationMinutes: 30,
    isActive: true,
  });
};

const book = (startTime) =>
  requestBookingWithTimer(customerId, {
    barberProfileId: String(barber._id),
    serviceIds: [String(service._id)],
    date: targetDate,
    startTime,
  });

describe("requestBookingWithTimer - weekly schedule validation", () => {
  it("accepts a booking inside working hours", async () => {
    await seed();

    const result = await book("10:00");

    expect(result.status).toBe("PENDING_BARBER");
    expect(result.startTime).toBe("10:00");
    expect(result.endTime).toBe("10:45"); // 30 min + 15 min buffer, unchanged
    expect(await Booking.countDocuments({})).toBe(1);
  });

  it("accepts the last slot even though the cleanup buffer runs past closing time", async () => {
    await seed();

    // Service ends exactly 13:00 (closing); buffer-inclusive end is 13:15
    const result = await book("12:30");

    expect(result.status).toBe("PENDING_BARBER");
    expect(result.endTime).toBe("13:15");
    // The service itself ends at closing time, so it is not flagged.
    expect(result.exceedsWorkingHours).toBe(false);
  });

  it("rejects a booking that starts before opening time", async () => {
    await seed();

    await expect(book("08:30")).rejects.toThrow("OUTSIDE_WORKING_HOURS");
    expect(await Booking.countDocuments({})).toBe(0);
  });

  it("accepts a booking that runs past closing time and flags it for the barber", async () => {
    await seed();

    // 12:45 + 30 min = 13:15, 15 min past closing (limit is 60 min)
    const result = await book("12:45");

    expect(result.status).toBe("PENDING_BARBER");
    expect(result.exceedsWorkingHours).toBe(true);

    const stored = await Booking.findById(result.bookingId).lean();
    expect(stored.exceedsWorkingHours).toBe(true);
  });

  it("rejects a booking that runs more than 60 minutes past closing time", async () => {
    await seed();
    const longService = await Service.create({
      branchId: service.branchId,
      categoryId: id(),
      name: "Long treatment",
      price: 2000,
      durationMinutes: 90,
      isActive: true,
    });

    // 12:45 + 90 min = 14:15, 75 min past closing
    await expect(
      requestBookingWithTimer(customerId, {
        barberProfileId: String(barber._id),
        serviceIds: [String(longService._id)],
        date: targetDate,
        startTime: "12:45",
      }),
    ).rejects.toThrow("OUTSIDE_WORKING_HOURS");
    expect(await Booking.countDocuments({})).toBe(0);
  });

  it("rejects a booking that starts at or after closing time", async () => {
    await seed();

    await expect(book("13:00")).rejects.toThrow("OUTSIDE_WORKING_HOURS");
    await expect(book("13:30")).rejects.toThrow("OUTSIDE_WORKING_HOURS");
    expect(await Booking.countDocuments({})).toBe(0);
  });

  it("rejects a booking on a non-working day", async () => {
    await seed({ isWorkingDay: false });

    await expect(book("10:00")).rejects.toThrow("BARBER_NOT_WORKING_THIS_DAY");
    expect(await Booking.countDocuments({})).toBe(0);
  });

  it("rejects a booking when the barber has no schedule for that day", async () => {
    await seed();
    await BarberSchedule.deleteOne({
      barberProfileId: barber._id,
      dayOfWeek: targetDay,
    });

    await expect(book("10:00")).rejects.toThrow("BARBER_NOT_WORKING_THIS_DAY");
  });

  it("rejects a booking that overlaps the scheduled break", async () => {
    await seed({ breakStart: "11:00", breakEnd: "11:30" });

    await expect(book("11:00")).rejects.toThrow("OVERLAPS_BREAK");
    expect(await Booking.countDocuments({})).toBe(0);
  });

  it("accepts a booking that ends exactly when the scheduled break starts", async () => {
    await seed({ breakStart: "11:00", breakEnd: "11:30" });

    // 10:30 + 30 min = 11:00, touching but not overlapping the break
    const result = await book("10:30");

    expect(result.status).toBe("PENDING_BARBER");
  });
});
