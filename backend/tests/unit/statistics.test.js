import { describe, it, expect, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Branch from "../../model/branchModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import User from "../../model/userModel.js";

import {
  getBarberStatistics,
  getOwnerBarberStatistics,
  getSalonStatistics,
} from "../../services/statistics/statisticsService.js";

const oid = () => new mongoose.Types.ObjectId();

let ids;

// Documents are inserted raw so the test does not depend on unrelated required fields.
const seed = async () => {
  const statuses = {};
  for (const name of ["COMPLETED", "CANCELLED", "CONFIRMED", "PENDING_BARBER"]) {
    const s = await Status.create({ name, type: "BOOKING" });
    statuses[name] = s._id;
  }

  ids = {
    owner: oid(),
    otherOwner: oid(),
    branch: oid(),
    barberUser: oid(),
    barberProfile: oid(),
    customer: oid(),
    statuses,
  };

  await Branch.collection.insertOne({
    _id: ids.branch,
    name: "Test Salon",
    ownerId: ids.owner,
    approvalStatus: "APPROVED",
    avgRating: 4.5,
    ratingCount: 10,
    deletedAt: null,
  });
  await User.collection.insertOne({ _id: ids.barberUser, name: "Ali Barber" });
  await BarberProfile.collection.insertOne({
    _id: ids.barberProfile,
    userId: ids.barberUser,
    currentBranchId: ids.branch,
    avgRating: 4.8,
    ratingCount: 5,
    deletedAt: null,
  });

  const today = new Date();
  today.setUTCHours(7, 0, 0, 0); // noon in Pakistan time, same calendar day
  const base = {
    customerId: ids.customer,
    barberId: ids.barberUser,
    branchId: ids.branch,
    bookingDate: today,
    startTime: "14:00",
    endTime: "14:30",
    depositAmount: 0,
    deletedAt: null,
  };
  await Booking.collection.insertMany([
    {
      ...base,
      statusId: statuses.COMPLETED,
      totalAmount: 1000,
      services: [{ name: "Haircut", price: 1000, durationMinutes: 30 }],
    },
    {
      ...base,
      statusId: statuses.COMPLETED,
      totalAmount: 500,
      services: [{ name: "Shave", price: 500, durationMinutes: 30 }],
    },
    { ...base, statusId: statuses.CANCELLED, totalAmount: 700, services: [] },
    { ...base, statusId: statuses.PENDING_BARBER, totalAmount: 300, services: [] },
  ]);
};

describe("statistics service", () => {
  beforeEach(async () => {
    await seed();
  });

  it("returns barber's own statistics", async () => {
    const stats = await getBarberStatistics(ids.barberUser, "week");

    expect(stats.summary.totalAppointments).toBe(4);
    expect(stats.summary.completedAppointments).toBe(2);
    expect(stats.summary.cancelledAppointments).toBe(1);
    expect(stats.summary.pendingRequests).toBe(1);
    expect(stats.summary.totalRevenue).toBe(1500);
    expect(stats.summary.averageBookingValue).toBe(750);
    expect(stats.summary.uniqueCustomers).toBe(1);
    expect(stats.summary.completionRate).toBe(67);
    expect(stats.revenueTrend).toHaveLength(7);
    expect(stats.revenueTrend.reduce((a, b) => a + b.revenue, 0)).toBe(1500);
    expect(stats.peakHours[0]).toEqual({ label: "2 PM", appointments: 2 });
    expect(stats.topServices[0].name).toBe("Haircut");
    expect(stats.rating).toEqual({ average: 4.8, count: 5 });
  });

  it("builds 4 buckets for month and 12 for year", async () => {
    const month = await getBarberStatistics(ids.barberUser, "month");
    const year = await getBarberStatistics(ids.barberUser, "year");
    expect(month.revenueTrend).toHaveLength(4);
    expect(year.revenueTrend).toHaveLength(12);
    expect(year.revenueTrend.reduce((a, b) => a + b.revenue, 0)).toBe(1500);
  });

  it("keeps year totals equal to the 12 month bars and echoes the salon", async () => {
    const [y, m] = new Date(Date.now() + 5 * 3600e3).toISOString().split("-").map(Number);
    const noonUtc = (year, month, day) => new Date(Date.UTC(year, month, day, 7));
    const at = (bookingDate, totalAmount) => ({
      customerId: ids.customer, barberId: ids.barberUser, branchId: ids.branch,
      statusId: ids.statuses.COMPLETED, bookingDate, startTime: "10:00", endTime: "10:30",
      totalAmount, services: [], deletedAt: null,
    });
    await Booking.collection.insertMany([
      at(noonUtc(y, m - 12, 1), 200), // first day of the oldest month: counted
      at(noonUtc(y, m - 12, 0), 900), // the day before it: not counted
      at(new Date(Date.now() + 24 * 3600e3), 5000), // completed "tomorrow": never revenue
    ]);

    const stats = await getSalonStatistics(ids.owner, ids.branch, "year");
    const sum = (key) => stats.revenueTrend.reduce((a, b) => a + b[key], 0);

    expect(stats.summary.totalRevenue).toBe(1700);
    expect(sum("revenue")).toBe(stats.summary.totalRevenue);
    expect(sum("appointments")).toBe(stats.summary.completedAppointments);
    expect(stats.branchId).toBe(String(ids.branch));
  });

  it("throws PROFILE_NOT_FOUND for unknown barber", async () => {
    await expect(getBarberStatistics(oid(), "week")).rejects.toThrow(
      "PROFILE_NOT_FOUND",
    );
  });

  it("returns salon statistics with top barbers for the owner", async () => {
    const stats = await getSalonStatistics(ids.owner, ids.branch, "week");

    expect(stats.summary.totalRevenue).toBe(1500);
    expect(stats.topBarbers).toEqual([
      { id: String(ids.barberUser), name: "Ali Barber", appointments: 2, revenue: 1500 },
    ]);
    expect(stats.rating).toEqual({ average: 4.5, count: 10 });
  });

  it("rejects an owner who does not own the salon", async () => {
    await expect(
      getSalonStatistics(ids.otherOwner, ids.branch, "week"),
    ).rejects.toThrow("UNAUTHORIZED");
    await expect(getSalonStatistics(ids.owner, oid(), "week")).rejects.toThrow(
      "BRANCH_NOT_FOUND",
    );
  });

  it("returns an individual barber's statistics for the owner", async () => {
    const stats = await getOwnerBarberStatistics(
      ids.owner,
      ids.branch,
      ids.barberProfile,
      "week",
    );
    expect(stats.barber.name).toBe("Ali Barber");
    expect(stats.summary.completedAppointments).toBe(2);

    await expect(
      getOwnerBarberStatistics(ids.owner, ids.branch, oid(), "week"),
    ).rejects.toThrow("BARBER_NOT_FOUND");
    await expect(
      getOwnerBarberStatistics(ids.otherOwner, ids.branch, ids.barberProfile, "week"),
    ).rejects.toThrow("UNAUTHORIZED");
  });
});
