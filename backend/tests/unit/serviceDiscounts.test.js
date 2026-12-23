// Date and time specific service discounts (phase 14): pricing, owner management,
// quote, booking, queue promotion, loyalty on top, and decision races.
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import BookingQueue from "../../model/bookingQueueModel.js";
import Status from "../../model/statusModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import DiscountSuggestion from "../../model/discountSuggestionModel.js";
import Service from "../../model/serviceModel.js";
import ServiceDiscount from "../../model/serviceDiscountModel.js";
import User from "../../model/userModel.js";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";
import { getBookingQuote } from "../../services/booking/bookingQuoteService.js";
import { rejectBooking } from "../../services/booking/bookingActionService.js";
import { matchingPercent, priceServicesForSlot } from "../../services/booking/servicePricingService.js";
import {
  createManualDiscount,
  listServiceDiscounts,
  cancelServiceDiscount,
} from "../../services/owner/serviceDiscountService.js";
import {
  acceptDiscountSuggestion,
  ignoreDiscountSuggestion,
} from "../../services/owner/discountSuggestionService.js";
import { getServicesList, updateService } from "../../services/owner/ownerSalonBarberService.js";
import { createServiceDiscountSchema } from "../../validation/owner/serviceDiscountValidation.js";
import { createBookingSchema } from "../../validation/booking/createBookingValidation.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const id = () => new mongoose.Types.ObjectId();
const dayString = (offset = 0) =>
  new Date(Date.now() + 5 * 3600 * 1000 + offset * 86400000).toISOString().slice(0, 10);
const errorOf = (promise) => promise.then(() => null, (e) => e);

let ownerId;
let branchId;
let barber;
let service;
let beard;

const addCustomer = async (points = 0) => {
  const _id = id();
  await User.collection.insertOne({
    _id, name: "Customer", email: `${_id}@t.local`, phone: String(_id).slice(-11),
    roles: ["CUSTOMER"], loyaltyPoints: points, deletedAt: null,
  });
  return String(_id);
};

const discount = (over = {}) =>
  ServiceDiscount.create({
    branchId, appliesToAll: true, serviceIds: [], date: dayString(0), startTime: "00:00",
    endTime: "24:00", percent: 20, source: "MANUAL", ...over,
  });

const selection = (over = {}) => ({
  barberProfileId: String(barber._id),
  serviceIds: [String(service._id)],
  date: dayString(0),
  startTime: "14:00",
  ...over,
});

beforeEach(async () => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  await Status.insertMany([
    ...["PENDING_BARBER", "PENDING_CUSTOMER", "PENDING_BARBER_APPROVAL", "CONFIRMED", "REJECTED", "CANCELLED", "EXPIRED", "COMPLETED", "NO_SHOW", "IN_PROGRESS"]
      .map((name) => ({ name, type: "BOOKING" })),
    ...["WAITING", "PROMOTED", "EXPIRED"].map((name) => ({ name, type: "QUEUE" })),
    { name: "SUCCESS", type: "PAYMENT" },
    { name: "PENDING", type: "REFUND" },
  ]);
  await Booking.init();
  ownerId = id();
  branchId = id();
  await insertApprovedBranch(branchId, { ownerId });
  const barberUser = id();
  await User.collection.insertOne({
    _id: barberUser, name: "Barber", email: `${barberUser}@t.local`, phone: String(barberUser).slice(-11), deletedAt: null,
  });
  barber = await BarberProfile.create({ userId: barberUser, currentBranchId: branchId, isAvailable: true });
  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: barber._id, dayOfWeek, startTime: "09:00", endTime: "18:00", isWorkingDay: true,
    })),
  );
  service = await Service.create({ branchId, categoryId: id(), name: "Haircut", price: 1000, durationMinutes: 30, isActive: true });
  beard = await Service.create({ branchId, categoryId: id(), name: "Beard", price: 500, durationMinutes: 15, isActive: true });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("pricing rules", () => {
  const rule = (over) => ({ appliesToAll: true, serviceIds: [], startTime: "00:00", endTime: "24:00", percent: 20, ...over });

  it("includes the start of a window and excludes its end", () => {
    const window = [rule({ startTime: "14:00", endTime: "16:00" })];
    expect(matchingPercent(window, service._id, 13 * 60 + 59)).toBe(0);
    expect(matchingPercent(window, service._id, 14 * 60)).toBe(20);
    expect(matchingPercent(window, service._id, 15 * 60 + 59)).toBe(20);
    expect(matchingPercent(window, service._id, 16 * 60)).toBe(0);
  });

  it("takes the highest discount, never the sum", () => {
    const rules = [rule({ percent: 20 }), rule({ percent: 35, appliesToAll: false, serviceIds: [service._id] }), rule({ percent: 50, appliesToAll: false, serviceIds: [beard._id] })];
    expect(matchingPercent(rules, service._id, 600)).toBe(35);
    expect(matchingPercent(rules, beard._id, 600)).toBe(50);
  });

  it("prices services line by line and totals them", async () => {
    await discount({ percent: 20, appliesToAll: false, serviceIds: [service._id] });
    const pricing = await priceServicesForSlot({
      branchId, services: [service.toObject(), beard.toObject()], date: dayString(0), startTime: "14:00",
    });
    expect(pricing).toMatchObject({ originalSubtotal: 1500, serviceDiscountAmount: 200, subtotal: 1300 });
    expect(pricing.lines).toMatchObject([
      { originalPrice: 1000, discountPercentage: 20, price: 800 },
      { originalPrice: 500, discountPercentage: 0, price: 500 },
    ]);
    // Another day or a cancelled discount gives the list price.
    const other = await priceServicesForSlot({ branchId, services: [service.toObject()], date: dayString(1), startTime: "14:00" });
    expect(other.subtotal).toBe(1000);
    await ServiceDiscount.updateMany({}, { status: "CANCELLED" });
    expect((await priceServicesForSlot({ branchId, services: [service.toObject()], date: dayString(0), startTime: "14:00" })).subtotal).toBe(1000);
  });
});

describe("owner manages discounts", () => {
  it("creates a whole-day discount for chosen or all services and lists it", async () => {
    const all = await createManualDiscount(String(ownerId), {
      branchId: String(branchId), date: dayString(2), discountPercentage: 15,
    });
    expect(all).toMatchObject({
      source: "MANUAL", appliesToAllServices: true, startTime: "00:00", endTime: "24:00", discountPercentage: 15, status: "UPCOMING",
    });
    const some = await createManualDiscount(String(ownerId), {
      branchId: String(branchId), serviceIds: [String(service._id)], date: dayString(0), startTime: "09:00", endTime: "23:00", discountPercentage: 30,
    });
    expect(some.status).toBe("ACTIVE"); // the test clock is 10:00 Karachi
    expect(some.services).toEqual([{ serviceId: service._id, name: "Haircut" }]);

    const listed = await listServiceDiscounts(String(ownerId), String(branchId), {});
    expect(listed.total).toBe(2);
    expect((await listServiceDiscounts(String(ownerId), String(branchId), { status: "ACTIVE" })).discounts).toHaveLength(1);
    expect((await listServiceDiscounts(String(ownerId), String(branchId), { source: "SUGGESTION" })).total).toBe(0);
  });

  it("refuses bad input and other owners", async () => {
    const create = (over) =>
      createManualDiscount(String(ownerId), { branchId: String(branchId), date: dayString(1), discountPercentage: 10, ...over });
    expect((await errorOf(create({ date: dayString(-1) }))).message).toBe("DISCOUNT_IN_PAST");
    expect((await errorOf(create({ date: dayString(0), startTime: "08:00", endTime: "09:30" }))).message).toBe("DISCOUNT_IN_PAST");
    expect((await errorOf(create({ date: "2027-02-30" }))).message).toBe("DISCOUNT_INVALID_DATE");
    expect((await errorOf(create({ startTime: "15:00", endTime: "14:00" }))).message).toBe("INVALID_TIME_WINDOW");
    expect((await errorOf(create({ serviceIds: [String(id())] }))).message).toBe("INVALID_SERVICE");
    expect((await errorOf(createManualDiscount(String(id()), { branchId: String(branchId), date: dayString(1), discountPercentage: 10 }))).message).toBe("UNAUTHORIZED");
    expect(await ServiceDiscount.countDocuments({})).toBe(0);

    const schema = (value) => createServiceDiscountSchema.validate({ branchId: String(branchId), date: dayString(1), discountPercentage: 10, ...value }).error;
    expect(schema({})).toBeUndefined();
    expect(schema({ endTime: "24:00" })).toBeUndefined();
    expect(schema({ discountPercentage: 71 })).toBeDefined();
    expect(schema({ discountPercentage: 0 })).toBeDefined();
    expect(schema({ startTime: "24:00" })).toBeDefined();
  });

  it("cancels an upcoming or active discount once, and not an ended one", async () => {
    const created = await createManualDiscount(String(ownerId), { branchId: String(branchId), date: dayString(3), discountPercentage: 10 });
    const cancelled = await cancelServiceDiscount(String(ownerId), String(created.discountId), String(branchId));
    expect(cancelled).toMatchObject({ status: "CANCELLED" });
    expect((await errorOf(cancelServiceDiscount(String(ownerId), String(created.discountId), String(branchId)))).message).toBe("DISCOUNT_ALREADY_CANCELLED");

    const ended = await discount({ date: dayString(-1) });
    expect((await errorOf(cancelServiceDiscount(String(ownerId), String(ended._id), String(branchId)))).message).toBe("DISCOUNT_EXPIRED");
    expect((await errorOf(cancelServiceDiscount(String(ownerId), String(id()), String(branchId)))).message).toBe("DISCOUNT_NOT_FOUND");
    expect((await errorOf(cancelServiceDiscount(String(id()), String(created.discountId), String(branchId)))).message).toBe("UNAUTHORIZED");
  });
});

describe("quote and booking", () => {
  it("quotes a service discount without any loyalty points", async () => {
    await discount({ startTime: "14:00", endTime: "16:00" });
    const customer = await addCustomer();

    const inside = await getBookingQuote(customer, selection());
    expect(inside).toMatchObject({
      originalSubtotal: 1000, serviceDiscountAmount: 200, subtotal: 800, discountAmount: 0,
      totalAmount: 800, depositAmount: 240, remainingAmount: 560, quoteId: null,
    });
    expect(inside.services).toMatchObject([{ originalPrice: 1000, discountPercentage: 20, price: 800 }]);

    const atEnd = await getBookingQuote(customer, selection({ startTime: "16:00" }));
    expect(atEnd).toMatchObject({ originalSubtotal: 1000, serviceDiscountAmount: 0, totalAmount: 1000, depositAmount: 300 });
    const noTime = await getBookingQuote(customer, { barberProfileId: String(barber._id), serviceIds: [String(service._id)] });
    expect(noTime.serviceDiscountAmount).toBe(0);
  });

  it("books at the discounted price and keeps the price snapshot", async () => {
    await discount();
    const customer = await addCustomer();

    const result = await requestBookingWithTimer(customer, { ...selection(), expectedTotalAmount: 800 });

    expect(result).toMatchObject({
      originalSubtotal: 1000, serviceDiscountAmount: 200, subtotal: 800, discountAmount: 0,
      totalAmount: 800, depositAmount: 240, remainingAmount: 560,
    });
    const saved = await Booking.findById(result.bookingId).lean();
    expect(saved).toMatchObject({ totalAmount: 800, depositAmount: 240, subtotalAmount: 800, originalSubtotalAmount: 1000, serviceDiscountAmount: 200 });
    expect(saved.services[0]).toMatchObject({ price: 800, originalPrice: 1000, discountPercentage: 20 });

    // Cancelling the discount later does not change the booking.
    await ServiceDiscount.updateMany({}, { status: "CANCELLED" });
    expect((await Booking.findById(result.bookingId).lean()).totalAmount).toBe(800);
  });

  it("asks for a fresh quote when the discount ended after the quote, and creates nothing", async () => {
    const rule = await discount();
    const customer = await addCustomer();
    const shown = await getBookingQuote(customer, selection());
    expect(shown.totalAmount).toBe(800);
    await ServiceDiscount.updateOne({ _id: rule._id }, { status: "CANCELLED" });

    const refused = await errorOf(requestBookingWithTimer(customer, { ...selection(), expectedTotalAmount: shown.totalAmount }));

    expect(refused).toMatchObject({
      code: "PRICE_CHANGED", statusCode: 409,
      details: { currentTotalAmount: 1000, currentDepositAmount: 300 },
    });
    expect(await Booking.countDocuments({})).toBe(0);
    // Without expectedTotalAmount (an old app) the booking is made at the current price.
    expect((await requestBookingWithTimer(customer, selection())).totalAmount).toBe(1000);
    expect(createBookingSchema.validate({ ...selection(), expectedTotalAmount: 800 }).error).toBeUndefined();
  });

  it("applies loyalty points on the discounted subtotal", async () => {
    const rule = await discount();
    const customer = await addCustomer(800);

    const quote = await getBookingQuote(customer, { ...selection(), redeemPoints: 200 });
    expect(quote).toMatchObject({
      originalSubtotal: 1000, serviceDiscountAmount: 200, subtotal: 800, discountAmount: 100,
      totalAmount: 700, depositAmount: 210, remainingAmount: 490,
    });
    // The 30% cap is on the discounted bill (Rs 240), so 400 points (Rs 200) at most.
    expect((await getBookingQuote(customer, { ...selection(), redeemPoints: 400 })).discountAmount).toBe(200);
    expect((await errorOf(getBookingQuote(customer, { ...selection(), redeemPoints: 500 }))).code).toBe("POINTS_EXCEED_DISCOUNT_CAP");

    const booked = await requestBookingWithTimer(customer, { ...selection(), quoteId: quote.quoteId, redeemPoints: 200 });
    expect(booked).toMatchObject({ originalSubtotal: 1000, serviceDiscountAmount: 200, subtotal: 800, discountAmount: 100, totalAmount: 700, depositAmount: 210 });
    expect(await Booking.findById(booked.bookingId).lean()).toMatchObject({
      totalAmount: 700, subtotalAmount: 800, originalSubtotalAmount: 1000, loyaltyDiscountAmount: 100, loyaltyPointsRedeemed: 200,
    });
    await ServiceDiscount.updateOne({ _id: rule._id }, { status: "CANCELLED" });
  });

  it("refuses a points quote when the discount changed before booking", async () => {
    const rule = await discount();
    const customer = await addCustomer(800);
    const quote = await getBookingQuote(customer, { ...selection(), redeemPoints: 200 });
    await ServiceDiscount.updateOne({ _id: rule._id }, { status: "CANCELLED" });

    const refused = await errorOf(requestBookingWithTimer(customer, { ...selection(), quoteId: quote.quoteId, redeemPoints: 200 }));

    expect(refused).toMatchObject({ code: "PRICE_CHANGED", statusCode: 409, details: { currentSubtotal: 1000 } });
    expect(await Booking.countDocuments({})).toBe(0);
  });

  it("prices a promoted queue booking with the discounts valid at that moment", async () => {
    const [first, second] = [await addCustomer(), await addCustomer()];
    const { bookingId } = await requestBookingWithTimer(first, selection());
    expect(await requestBookingWithTimer(second, selection())).toMatchObject({ queued: true });
    await discount({ percent: 25 });

    await rejectBooking(barber.userId, bookingId, "Busy");

    const promoted = await Booking.findOne({ customerId: second }).lean();
    expect(promoted).toMatchObject({ totalAmount: 750, originalSubtotalAmount: 1000, serviceDiscountAmount: 250, depositAmount: 225 });
    expect(promoted.services[0]).toMatchObject({ price: 750, originalPrice: 1000, discountPercentage: 25 });
    expect(await BookingQueue.countDocuments({ customerId: second })).toBe(1);
  });
});

describe("old permanent field", () => {
  it("shows the discount active now, ignores writes, and never removes a scheduled discount", async () => {
    const now = await discount({ appliesToAll: false, serviceIds: [service._id], percent: 20 });
    const later = await discount({ date: dayString(3), percent: 40 });
    await Service.updateOne({ _id: beard._id }, { discountPercentage: 70 }); // old permanent value: no effect

    const list = await getServicesList(String(ownerId), String(branchId), {});
    const row = (name) => list.services.find((s) => s.name === name);
    expect(row("Haircut")).toMatchObject({ discountPercentage: 20, finalPrice: 800 });
    expect(row("Beard")).toMatchObject({ discountPercentage: 0, finalPrice: 500 });

    const updated = await updateService(String(ownerId), String(branchId), String(service._id), { discountPercentage: 0 });
    expect(updated.discountPercentage).toBe(20);
    expect(await ServiceDiscount.countDocuments({ status: "ACTIVE", _id: { $in: [now._id, later._id] } })).toBe(2);
  });
});

describe("accept and ignore decisions", () => {
  const suggestion = (over = {}) =>
    DiscountSuggestion.create({
      branchId, date: dayString(1), occupancyPercent: 10, bookedMinutes: 40, capacityMinutes: 480,
      suggestedDiscountPercent: 20, ...over,
    });

  it("accepts with a time window and creates one dated discount", async () => {
    const created = await suggestion();
    const accepted = await acceptDiscountSuggestion(String(ownerId), String(created._id), {
      branchId: String(branchId), startTime: "14:00", endTime: "18:00",
    });
    expect(accepted).toMatchObject({ status: "ACCEPTED", startTime: "14:00", endTime: "18:00" });
    expect(await ServiceDiscount.find({}).lean()).toMatchObject([
      { source: "SUGGESTION", percent: 20, startTime: "14:00", endTime: "18:00", date: dayString(1), appliesToAll: true },
    ]);
    // The owner sees it in the same list.
    expect((await listServiceDiscounts(String(ownerId), String(branchId), { source: "SUGGESTION" })).total).toBe(1);
  });

  it("refuses a bad window before touching the suggestion", async () => {
    const created = await suggestion();
    const refused = await errorOf(acceptDiscountSuggestion(String(ownerId), String(created._id), {
      branchId: String(branchId), startTime: "18:00", endTime: "14:00",
    }));
    expect(refused.message).toBe("INVALID_TIME_WINDOW");
    expect((await DiscountSuggestion.findById(created._id)).status).toBe("PENDING");
    expect(await ServiceDiscount.countDocuments({})).toBe(0);
  });

  it("lets only one of two simultaneous decisions win, and a loser changes no price", async () => {
    for (let round = 0; round < 5; round += 1) {
      await ServiceDiscount.deleteMany({});
      await DiscountSuggestion.deleteMany({});
      const created = await suggestion();
      const body = { branchId: String(branchId) };

      const [accepted, ignored] = await Promise.allSettled([
        acceptDiscountSuggestion(String(ownerId), String(created._id), body),
        ignoreDiscountSuggestion(String(ownerId), String(created._id), body),
      ]);

      const wins = [accepted, ignored].filter((r) => r.status === "fulfilled");
      expect(wins).toHaveLength(1);
      const loser = [accepted, ignored].find((r) => r.status === "rejected");
      expect(loser.reason.message).toBe("SUGGESTION_ALREADY_DECIDED");
      const stored = await DiscountSuggestion.findById(created._id);
      expect(await ServiceDiscount.countDocuments({})).toBe(stored.status === "ACCEPTED" ? 1 : 0);
    }
  });

  it("undoes the decision when the discount cannot be created", async () => {
    const created = await suggestion();
    jest.spyOn(ServiceDiscount, "create").mockRejectedValueOnce(new Error("database down"));

    const failed = await errorOf(acceptDiscountSuggestion(String(ownerId), String(created._id), { branchId: String(branchId) }));

    expect(failed.message).toBe("database down");
    expect(await DiscountSuggestion.findById(created._id)).toMatchObject({ status: "PENDING", discountId: null });
    expect(await ServiceDiscount.countDocuments({})).toBe(0);
    // The owner can try again.
    expect((await acceptDiscountSuggestion(String(ownerId), String(created._id), { branchId: String(branchId) })).status).toBe("ACCEPTED");
  });
});
