import { describe, it, expect, beforeEach } from "@jest/globals";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import Service from "../../model/serviceModel.js";

import { fetchAvailableSlots } from "../../services/customer/bookingDetailsService.js";

const DAYS = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

// A date 3 days ahead in Asia/Karachi (UTC+5), so "past time today" never interferes.
const targetDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000 + 5 * 60 * 60 * 1000)
  .toISOString()
  .slice(0, 10);

const id = () => new mongoose.Types.ObjectId();

let barber;
let service;
let statuses;

const seed = async () => {
  const statusDocs = await Status.insertMany([
    { name: "CONFIRMED", type: "BOOKING" },
    { name: "CANCELLED", type: "BOOKING" },
  ]);
  statuses = Object.fromEntries(statusDocs.map((s) => [s.name, s]));

  const branchId = id();
  await insertApprovedBranch(branchId);

  barber = await BarberProfile.create({
    userId: id(),
    currentBranchId: branchId,
    isAvailable: true,
  });

  // Working 09:00-13:00 every day, no break
  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: barber._id,
      dayOfWeek,
      startTime: "09:00",
      endTime: "13:00",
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

// 10:00-10:45 = 30 min service + 15 min buffer, same shape the booking flow stores
const createBookingAt10 = (statusName) =>
  Booking.create({
    appointmentCode: `TRM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    customerId: id(),
    barberId: barber.userId,
    branchId: barber.currentBranchId,
    statusId: statuses[statusName]._id,
    bookingDate: new Date(`${targetDate}T00:00:00.000Z`),
    startTime: "10:00",
    endTime: "10:45",
    services: [{ name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800,
    depositAmount: 240,
    isActive: true,
    isOffPeakBooking: false,
  });

const startTimes = (result) => result.availableSlots.map((s) => s.startTime);

describe("available-slots respects existing bookings", () => {
  beforeEach(async () => {
    await seed();
  });

  it("shows every slot when the barber has no bookings (control)", async () => {
    const result = await fetchAvailableSlots(
      String(barber._id),
      targetDate,
      String(service._id),
    );

    expect(startTimes(result)).toEqual(
      expect.arrayContaining(["09:00", "10:00", "10:30", "11:00"]),
    );
  });

  it("names the salon and services so the app can check the reply", async () => {
    const result = await fetchAvailableSlots(
      String(barber._id),
      targetDate,
      String(service._id),
    );

    expect(result.branchId).toBe(String(barber.currentBranchId));
    expect(result.services).toEqual([{ serviceId: String(service._id) }]);
  });

  it("does NOT show slots that overlap a CONFIRMED booking", async () => {
    await createBookingAt10("CONFIRMED");

    const result = await fetchAvailableSlots(
      String(barber._id),
      targetDate,
      String(service._id),
    );
    const times = startTimes(result);

    // 10:00 and 10:30 both overlap the 10:00-10:45 booking
    expect(times).not.toContain("10:00");
    expect(times).not.toContain("10:30");
    // Slots outside the booking are still offered
    expect(times).toContain("09:00");
    expect(times).toContain("11:00");
  });

  it("still shows the slot when the booking is CANCELLED", async () => {
    await createBookingAt10("CANCELLED");

    const result = await fetchAvailableSlots(
      String(barber._id),
      targetDate,
      String(service._id),
    );

    expect(startTimes(result)).toContain("10:00");
  });
});
