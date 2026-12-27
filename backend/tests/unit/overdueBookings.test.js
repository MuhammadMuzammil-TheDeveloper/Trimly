import { describe, it, expect, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
// The upcoming list populates the customer and the salon.
import "../../model/userModel.js";
import "../../model/branchModel.js";
import * as bookingRepository from "../../repository/bookingRepository.js";

const id = () => new mongoose.Types.ObjectId();
const barberUserId = id();
let statuses;

const makeBooking = (name, date, startTime, over = {}) =>
  Booking.create({
    appointmentCode: `TRM-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    customerId: id(),
    barberId: barberUserId,
    branchId: id(),
    statusId: statuses[name]._id,
    bookingDate: new Date(`${date}T00:00:00.000Z`),
    startTime,
    endTime: "23:00",
    services: [{ name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800,
    depositAmount: 240,
    isActive: true,
    isOffPeakBooking: false,
    ...over,
  });

describe("confirmed visits that were never started", () => {
  beforeEach(async () => {
    const docs = await Status.insertMany([
      { name: "CONFIRMED", type: "BOOKING" },
      { name: "IN_PROGRESS", type: "BOOKING" },
      { name: "NO_SHOW", type: "BOOKING" },
    ]);
    statuses = Object.fromEntries(docs.map((s) => [s.name, s]));
  });

  it("stay in the barber's upcoming list after their start time", async () => {
    await makeBooking("CONFIRMED", "2020-01-01", "10:00");
    const result = await bookingRepository.findUpcomingBookingsByBarber(
      barberUserId,
      "2026-12-19",
      "12:00",
      [statuses.CONFIRMED._id],
    );
    expect(result.total).toBe(1);
  });

  it("are found by cutoff, and a recent or later one is not", async () => {
    const old = await makeBooking("CONFIRMED", "2026-12-18", "09:00");
    await makeBooking("CONFIRMED", "2026-12-19", "10:30");
    await makeBooking("CONFIRMED", "2026-12-20", "09:00");
    await makeBooking("IN_PROGRESS", "2026-12-18", "09:30");

    const found = await bookingRepository.findConfirmedStartedBefore("2026-12-19", "09:30");
    expect(found.map((b) => String(b._id))).toEqual([String(old._id)]);

    const sameDay = await bookingRepository.findConfirmedStartedBefore("2026-12-19", "10:30");
    expect(sameDay).toHaveLength(2);
  });

  it("are closed as a no-show only while still confirmed", async () => {
    const booking = await makeBooking("CONFIRMED", "2026-12-18", "09:00");
    const started = await makeBooking("IN_PROGRESS", "2026-12-18", "09:30");

    const closed = await bookingRepository.markConfirmedBookingAsNoShow(booking._id);
    expect(String(closed.statusId)).toBe(String(statuses.NO_SHOW._id));
    expect(closed.isActive).toBe(false);

    expect(await bookingRepository.markConfirmedBookingAsNoShow(started._id)).toBeNull();
    expect(await bookingRepository.markConfirmedBookingAsNoShow(booking._id)).toBeNull();
  });
});
