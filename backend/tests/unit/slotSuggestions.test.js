import { describe, it, expect } from "@jest/globals";
import mongoose from "mongoose";
import User from "../../model/userModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import Service from "../../model/serviceModel.js";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import { getSuggestedSlots } from "../../services/customer/suggestedSlotsService.js";
import { suggestedSlotsQuerySchema } from "../../validation/customer/suggestedSlotsValidation.js";
import {
  seedBookingDensity,
  clearSeededBookings,
} from "../../scripts/seedBookingDensity.js";

const id = () => new mongoose.Types.ObjectId();
const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

const setup = async () => {
  const [barber, profile, branch, service] = [id(), id(), id(), id()];
  await Status.create({ name: "COMPLETED", type: "BOOKING" });
  await User.collection.insertOne({
    _id: id(), email: "c@test.local", phone: "03000000021", roles: ["CUSTOMER"], deletedAt: null,
  });
  await BarberProfile.collection.insertOne({
    _id: profile, userId: barber, currentBranchId: branch, isAvailable: true, deletedAt: null,
  });
  await BarberSchedule.collection.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: profile, dayOfWeek,
      startTime: "00:00", endTime: "23:00", isWorkingDay: true,
    })),
  );
  await insertApprovedBranch(branch);
  await Service.collection.insertOne({
    _id: service, branchId: branch, name: "Haircut", price: 800,
    durationMinutes: 30, isActive: true, deletedAt: null,
  });
  const date = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { barber, profile: String(profile), query: { date, serviceId: String(service) } };
};

describe("smart slot suggestions (P4-37)", () => {
  it("puts quiet times first after 6 weeks of history", async () => {
    const { profile, query } = await setup();
    await seedBookingDensity(profile);

    const all = await getSuggestedSlots(profile, {
      ...query, preferredTime: "22:00", limit: 100,
    });
    expect(all.strategy).toBe("BOOKING_DENSITY");
    expect(all.history.weeksOfData).toBe(6);

    const at = (time) => all.suggestedSlots.find((s) => s.startTime === time);
    expect(at("22:00").density).toMatchObject({ busyWeeks: 5, level: "HIGH" });
    expect(at("00:00").density).toMatchObject({ busyWeeks: 1, level: "LOW" });
    expect(at("05:00").density.busyWeeks).toBe(0);

    const shares = all.suggestedSlots.map((s) => s.density.share);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    // The preferred time is busy, so it is not suggested first.
    expect(all.suggestedSlots[0].density.level).toBe("LOW");
    expect(all.suggestedSlots[0].whySuggested).toContain("Usually free");
  });

  it("falls back to the preferred time with under 4 weeks of data", async () => {
    const { profile, barber, query } = await setup();
    await seedBookingDensity(profile);
    await Booking.deleteMany({
      barberId: barber,
      bookingDate: { $lt: new Date(Date.now() - 21 * 24 * 60 * 60 * 1000) },
    });

    const result = await getSuggestedSlots(profile, { ...query, preferredTime: "22:00" });
    expect(result.strategy).toBe("NOT_ENOUGH_HISTORY");
    expect(result.suggestedSlots[0]).toMatchObject({ startTime: "22:00", density: null });
    expect(result.suggestedSlots).toHaveLength(5);

    expect((await clearSeededBookings(barber)).deletedCount).toBeGreaterThan(0);
  });

  it("returns the services the suggestions were made for", async () => {
    const { profile, query } = await setup();
    const second = id();
    await Service.collection.insertOne({
      _id: second, branchId: (await Service.findById(query.serviceId)).branchId, name: "Beard", price: 400,
      durationMinutes: 15, isActive: true, deletedAt: null,
    });

    const single = await getSuggestedSlots(profile, query);
    expect(single.serviceIds).toEqual([query.serviceId]);

    const both = await getSuggestedSlots(profile, {
      date: query.date, serviceIds: `${query.serviceId},${second}`,
    });
    expect(both.serviceIds).toEqual([query.serviceId, String(second)]);
  });

  it("validates the query", () => {
    const serviceId = String(id());
    const check = (value) => suggestedSlotsQuerySchema.validate(value).error;
    expect(check({ date: "2027-01-04", serviceId })).toBeUndefined();
    expect(check({ date: "2027-01-04" })).toBeDefined();
    expect(check({ date: "2027-01-04", serviceId, preferredTime: "25:00" })).toBeDefined();
    expect(check({ date: "2027-01-04", serviceId, limit: 21 })).toBeDefined();
  });
});
