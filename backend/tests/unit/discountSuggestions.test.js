import { describe, it, expect } from "@jest/globals";
import mongoose from "mongoose";
import "../../model/userModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Branch from "../../model/branchModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import Service from "../../model/serviceModel.js";
import ServiceDiscount from "../../model/serviceDiscountModel.js";
import {
  getDiscountSuggestions,
  acceptDiscountSuggestion,
  ignoreDiscountSuggestion,
} from "../../services/owner/discountSuggestionService.js";
import { suggestedPercentFor } from "../../config/discountSuggestion.js";
import { acceptDiscountSuggestionSchema } from "../../validation/owner/discountSuggestionValidation.js";

const id = () => new mongoose.Types.ObjectId();
const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const DAY_MS = 24 * 60 * 60 * 1000;

const tomorrow = () => {
  const today = new Date(
    `${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date())}T00:00:00.000Z`,
  );
  return new Date(today.getTime() + DAY_MS);
};

// One barber working 09:00-17:00 (480 min) every day.
const setup = async () => {
  const [owner, profile, barberUser, category] = [id(), id(), id(), id()];
  const branch = id();
  await Branch.collection.insertOne({ _id: branch, name: "Test Salon", ownerId: owner, approvalStatus: "APPROVED", deletedAt: null });
  await BarberProfile.collection.insertOne({
    _id: profile, userId: barberUser, currentBranchId: branch, isAvailable: true, deletedAt: null,
  });
  await BarberSchedule.collection.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: profile, dayOfWeek, startTime: "09:00", endTime: "17:00", isWorkingDay: true,
    })),
  );
  const services = [id(), id()];
  await Service.collection.insertMany(
    services.map((_id, i) => ({
      _id, branchId: branch, categoryId: category, name: `Service ${i}`, price: 1000,
      discountPercentage: i === 0 ? 5 : 0, durationMinutes: 30, isActive: true, deletedAt: null,
    })),
  );
  const confirmed = await Status.create({ name: "CONFIRMED", type: "BOOKING" });
  const book = (date, startTime, endTime) =>
    Booking.collection.insertOne({
      customerId: id(), barberId: barberUser, branchId: branch, statusId: confirmed._id,
      bookingDate: date, startTime, endTime, deletedAt: null,
    });
  return { owner: String(owner), branch: String(branch), services, book };
};

describe("off-peak discount suggestions (P4-39)", () => {
  it("maps occupancy to a discount tier", () => {
    expect(suggestedPercentFor(0)).toBe(20);
    expect(suggestedPercentFor(14.9)).toBe(20);
    expect(suggestedPercentFor(20)).toBe(15);
    expect(suggestedPercentFor(34.9)).toBe(10);
    expect(suggestedPercentFor(35)).toBe(0);
  });

  it("suggests only days below 35% occupancy", async () => {
    const { owner, branch, book } = await setup();
    const first = tomorrow();
    await book(first, "09:00", "12:00"); // 180 / 480 = 37.5% -> not suggested
    await book(new Date(first.getTime() + DAY_MS), "09:00", "10:40"); // 100 / 480 = 20.8%

    const result = await getDiscountSuggestions(owner, branch, 3);
    expect(result.thresholdPercent).toBe(35);
    expect(result.suggestions.map((s) => s.date)).toEqual([
      new Date(first.getTime() + DAY_MS).toISOString().slice(0, 10),
      new Date(first.getTime() + 2 * DAY_MS).toISOString().slice(0, 10),
    ]);
    expect(result.suggestions[0]).toMatchObject({
      occupancyPercent: 20.8, bookedMinutes: 100, capacityMinutes: 480,
      suggestedDiscountPercent: 15, status: "PENDING",
    });
    expect(result.suggestions[1]).toMatchObject({ occupancyPercent: 0, suggestedDiscountPercent: 20 });

    // A second call returns the same suggestion ids (no duplicates).
    const again = await getDiscountSuggestions(owner, branch, 3);
    expect(again.suggestions.map((s) => s.suggestionId)).toEqual(
      result.suggestions.map((s) => s.suggestionId),
    );
  });

  it("owner can accept: discount is applied to the services", async () => {
    const { owner, branch, services } = await setup();
    const { suggestions } = await getDiscountSuggestions(owner, branch, 1);
    const [first] = suggestions;

    const accepted = await acceptDiscountSuggestion(owner, String(first.suggestionId), { branchId: branch });
    expect(accepted.status).toBe("ACCEPTED");
    expect(accepted.appliedServices).toHaveLength(2);
    expect(accepted.appliedServices[0]).toMatchObject({ previousDiscountPercent: 0, discountPercent: 20 });

    // The discount is a dated record, not a change on the services.
    const [discount] = await ServiceDiscount.find({}).lean();
    expect(discount).toMatchObject({
      appliesToAll: true, percent: 20, source: "SUGGESTION", date: first.date,
      startTime: "00:00", endTime: "24:00", status: "ACTIVE",
    });
    expect(accepted).toMatchObject({ discountId: discount._id, startTime: "00:00", endTime: "24:00" });
    expect((await Service.find({ _id: services[0] }).lean())[0].discountPercentage).toBe(5);

    await expect(
      acceptDiscountSuggestion(owner, String(first.suggestionId), { branchId: branch }),
    ).rejects.toThrow("SUGGESTION_ALREADY_DECIDED");
    // The decision is kept on the next fetch.
    const next = await getDiscountSuggestions(owner, branch, 1);
    expect(next.suggestions[0].status).toBe("ACCEPTED");
  });

  it("accepts a chosen percentage on chosen services only", async () => {
    const { owner, branch, services } = await setup();
    const { suggestions } = await getDiscountSuggestions(owner, branch, 1);
    await acceptDiscountSuggestion(owner, String(suggestions[0].suggestionId), {
      branchId: branch, serviceIds: [String(services[1])], discountPercentage: 12,
    });
    const [discount] = await ServiceDiscount.find({}).lean();
    expect(discount).toMatchObject({ appliesToAll: false, percent: 12 });
    expect(discount.serviceIds.map(String)).toEqual([String(services[1])]);
    expect(await ServiceDiscount.countDocuments({})).toBe(1);
  });

  it("owner can ignore and nothing changes", async () => {
    const { owner, branch, services } = await setup();
    const { suggestions } = await getDiscountSuggestions(owner, branch, 1);
    const ignored = await ignoreDiscountSuggestion(owner, String(suggestions[0].suggestionId), { branchId: branch });
    expect(ignored.status).toBe("IGNORED");
    expect((await Service.find({ _id: services[0] }).lean())[0].discountPercentage).toBe(5);
    await expect(
      ignoreDiscountSuggestion(owner, String(suggestions[0].suggestionId), { branchId: branch }),
    ).rejects.toThrow("SUGGESTION_ALREADY_DECIDED");
  });

  it("rejects other owners, unknown salons, unknown services and bad input", async () => {
    const { owner, branch, services } = await setup();
    await expect(getDiscountSuggestions(String(id()), branch, 1)).rejects.toThrow("UNAUTHORIZED");
    await expect(getDiscountSuggestions(owner, String(id()), 1)).rejects.toThrow("BRANCH_NOT_FOUND");
    const { suggestions } = await getDiscountSuggestions(owner, branch, 1);
    const sid = String(suggestions[0].suggestionId);
    await expect(acceptDiscountSuggestion(owner, String(id()), { branchId: branch })).rejects.toThrow("SUGGESTION_NOT_FOUND");
    await expect(
      acceptDiscountSuggestion(owner, sid, { branchId: branch, serviceIds: [String(id())] }),
    ).rejects.toThrow("INVALID_SERVICE");
    expect(acceptDiscountSuggestionSchema.validate({ branchId: branch, discountPercentage: 80 }).error).toBeDefined();
    expect(acceptDiscountSuggestionSchema.validate({ branchId: branch, serviceIds: [String(services[0])] }).error).toBeUndefined();
  });

  it("ignores days with no working barber", async () => {
    const { owner, branch } = await setup();
    await BarberSchedule.updateMany({}, { isWorkingDay: false });
    expect((await getDiscountSuggestions(owner, branch, 7)).suggestions).toEqual([]);
  });
});
