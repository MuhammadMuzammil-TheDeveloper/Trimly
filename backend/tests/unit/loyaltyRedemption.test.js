// Loyalty redemption (phase 13): quote, discounted booking, taking the points
// when the deposit is paid, giving them back, and the safety rules.
import { describe, it, expect, beforeEach, afterEach, afterAll, beforeAll, jest } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import BookingQueue from "../../model/bookingQueueModel.js";
import Status from "../../model/statusModel.js";
import Payment from "../../model/paymentModel.js";
import Refund from "../../model/refundModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import LoyaltyEntry from "../../model/loyaltyEntryModel.js";
import LoyaltyQuote from "../../model/loyaltyQuoteModel.js";
import Service from "../../model/serviceModel.js";
import User from "../../model/userModel.js";
import bookingRoute from "../../route/bookingRoute.js";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";

import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";
import { getBookingQuote } from "../../services/booking/bookingQuoteService.js";
import { acceptBooking, rejectBooking, payDeposit } from "../../services/booking/bookingActionService.js";
import { cancelBooking } from "../../services/booking/cancelBookingService.js";
import { barberRescheduleRequest, customerRespondToReschedule } from "../../services/booking/barberRescheduleService.js";
import { startService, completeService } from "../../services/barber/barberOperationService.js";
import { ownerCancelBooking } from "../../services/owner/ownerSubstituteService.js";
import { getMyBookings } from "../../services/booking/getBookingService.js";
import {
  awardVisitPoints,
  getLoyaltySummary,
  redeemPointsForBooking,
  restoreRedeemedPoints,
} from "../../services/customer/loyaltyService.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const id = () => new mongoose.Types.ObjectId();
const today = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const tomorrow = () =>
  new Date(new Date(`${today()}T00:00:00.000Z`).getTime() + 86400000).toISOString().slice(0, 10);
const later = (minutes) => jest.setSystemTime(Date.now() + minutes * 60 * 1000);

let ownerId;
let branchId;
let barber;
let service;
let statusIds;

const addCustomer = async (points = 800) => {
  const _id = id();
  await User.collection.insertOne({
    _id,
    name: "Customer",
    email: `${_id}@test.local`,
    phone: String(_id).slice(-11),
    roles: ["CUSTOMER"],
    loyaltyPoints: points,
    deletedAt: null,
  });
  return _id;
};

beforeEach(async () => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  delete process.env.LOYALTY_REDEMPTION_ENABLED;
  const docs = await Status.insertMany([
    ...[
      "PENDING_BARBER", "PENDING_CUSTOMER", "PENDING_BARBER_APPROVAL", "PENDING_CUSTOMER_RESCHEDULE",
      "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED", "EXPIRED", "NO_SHOW",
    ].map((name) => ({ name, type: "BOOKING" })),
    ...["WAITING", "PROMOTED", "EXPIRED"].map((name) => ({ name, type: "QUEUE" })),
    { name: "SUCCESS", type: "PAYMENT" },
    { name: "PENDING", type: "REFUND" },
  ]);
  statusIds = Object.fromEntries(docs.map((s) => [`${s.type}:${s.name}`, s._id]));
  await Booking.init();
  await LoyaltyEntry.init();
  await LoyaltyQuote.init();

  ownerId = id();
  branchId = id();
  await insertApprovedBranch(branchId, { ownerId });
  const barberUser = id();
  await User.collection.insertOne({
    _id: barberUser, name: "Barber", email: `${barberUser}@test.local`,
    phone: String(barberUser).slice(-11), deletedAt: null,
  });
  barber = await BarberProfile.create({ userId: barberUser, currentBranchId: branchId, isAvailable: true });
  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: barber._id, dayOfWeek, startTime: "09:00", endTime: "18:00", isWorkingDay: true,
    })),
  );
  service = await Service.create({
    branchId, categoryId: id(), name: "Haircut", price: 1000, durationMinutes: 30, isActive: true,
  });
});

afterEach(() => {
  delete process.env.LOYALTY_REDEMPTION_ENABLED;
});

const selection = (over = {}) => ({
  barberProfileId: String(barber._id),
  serviceIds: [String(service._id)],
  date: today(),
  startTime: "14:00",
  ...over,
});

const quoteFor = (customer, points, over = {}) =>
  getBookingQuote(customer, { ...selection(over), redeemPoints: points });

const bookWith = (customer, quote, over = {}) =>
  requestBookingWithTimer(String(customer), {
    ...selection(over),
    quoteId: quote.quoteId,
    redeemPoints: quote.pointsToRedeem,
  });

const bookPlain = (customer, over = {}) => requestBookingWithTimer(String(customer), selection(over));

const errorOf = (promise) => promise.then(() => null, (e) => e);
const balanceOf = async (customer) => (await User.findById(customer).lean()).loyaltyPoints;
const ledgerSum = async (customer) =>
  (await LoyaltyEntry.find({ customerId: customer }).lean()).reduce((t, e) => t + e.points, 0);
const statusOf = async (bookingId) =>
  (await Booking.findById(bookingId).populate("statusId")).statusId.name;

// A discounted booking that is accepted and paid.
const paidWithPoints = async (customer, points = 200, over = {}) => {
  const quote = await quoteFor(customer, points, over);
  const { bookingId } = await bookWith(customer, quote, over);
  await acceptBooking(barber.userId, bookingId);
  await payDeposit(customer, bookingId);
  return bookingId;
};

describe("what was already working", () => {
  it("earns points once per paid visit, with the bonus on the fifth", async () => {
    const customer = await addCustomer(0);
    for (let i = 0; i < 5; i += 1) {
      const bookingId = id();
      await awardVisitPoints({ customerId: customer, bookingId, totalAmount: 800 });
      await awardVisitPoints({ customerId: customer, bookingId, totalAmount: 800 }); // retry
    }

    expect(await LoyaltyEntry.countDocuments({ customerId: customer, type: "EARN" })).toBe(5);
    expect(await balanceOf(customer)).toBe(60);
    expect(await ledgerSum(customer)).toBe(60);
  });

  it("books without any loyalty fields exactly as before", async () => {
    const customer = await addCustomer(800);

    const result = await bookPlain(customer);

    expect(result).toMatchObject({ totalAmount: 1000, depositAmount: 300, subtotal: 1000, discountAmount: 0, pointsToRedeem: 0, quoteId: null });
    const saved = await Booking.findById(result.bookingId);
    expect(saved.loyaltyPointsRedeemed).toBe(0);
    expect(await LoyaltyEntry.countDocuments({})).toBe(0);
  });

  it("still previews a zero-point quote", async () => {
    const customer = await addCustomer(800);
    const preview = await getBookingQuote(customer, { barberProfileId: String(barber._id), serviceIds: [String(service._id)] });
    expect(preview).toMatchObject({ subtotal: 1000, discountAmount: 0, totalAmount: 1000, depositAmount: 300, quoteId: null });
  });
});

describe("balance and quote", () => {
  it("shows what can be spent in blocks of 100", async () => {
    expect((await getLoyaltySummary(await addCustomer(800))).redeemablePoints).toBe(800);
    expect((await getLoyaltySummary(await addCustomer(250))).redeemablePoints).toBe(200);
    expect((await getLoyaltySummary(await addCustomer(99))).redeemablePoints).toBe(0);
    process.env.LOYALTY_REDEMPTION_ENABLED = "false";
    expect((await getLoyaltySummary(await addCustomer(800))).redeemablePoints).toBe(0);
  });

  it("prices 200 points on PKR 1,000 and spends nothing", async () => {
    const customer = await addCustomer(800);

    const quote = await quoteFor(customer, 200);

    expect(quote).toMatchObject({
      subtotal: 1000, discountAmount: 100, pointsToRedeem: 200, totalAmount: 900, depositAmount: 270, currency: "PKR",
    });
    expect(quote.quoteId).toMatch(/^[0-9a-f]{24}$/);
    const minutes = (new Date(quote.expiresAt) - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(4.9);
    expect(minutes).toBeLessThanOrEqual(5);
    expect(await balanceOf(customer)).toBe(800);
    expect(await Booking.countDocuments({})).toBe(0);
    expect(await LoyaltyEntry.countDocuments({ type: "REDEEM" })).toBe(0);
  });

  it("allows 600 points on PKR 1,000 and refuses 700, 150 and more than the balance", async () => {
    const rich = await addCustomer(1000);
    expect((await quoteFor(rich, 600)).discountAmount).toBe(300);

    const over = await errorOf(quoteFor(rich, 700));
    expect(over).toMatchObject({ code: "POINTS_EXCEED_DISCOUNT_CAP", statusCode: 409 });
    expect(await errorOf(quoteFor(rich, 150))).toMatchObject({ code: "INVALID_POINTS_INCREMENT", statusCode: 400 });
    const poor = await addCustomer(100);
    expect(await errorOf(quoteFor(poor, 200))).toMatchObject({ code: "INSUFFICIENT_POINTS", statusCode: 409 });
  });

  it("refuses when redemption is switched off, and when the time is missing or past", async () => {
    const customer = await addCustomer(800);
    expect(await errorOf(getBookingQuote(customer, { barberProfileId: String(barber._id), serviceIds: [String(service._id)], redeemPoints: 200 })))
      .toMatchObject({ code: "QUOTE_TIME_REQUIRED", statusCode: 400 });
    expect(await errorOf(quoteFor(customer, 200, { startTime: "09:00" }))).toMatchObject({ code: "START_TIME_PASSED" });

    process.env.LOYALTY_REDEMPTION_ENABLED = "false";
    expect(await errorOf(quoteFor(customer, 200))).toMatchObject({ code: "REDEMPTION_UNAVAILABLE", statusCode: 409 });
  });
});

describe("booking with points (working hours)", () => {
  it("saves the discount, takes the points when the deposit is paid, and earns on the final price", async () => {
    const customer = await addCustomer(800);
    const quote = await quoteFor(customer, 200);

    const request = await bookWith(customer, quote);
    expect(request).toMatchObject({ subtotal: 1000, discountAmount: 100, pointsToRedeem: 200, totalAmount: 900, depositAmount: 270, quoteId: quote.quoteId });
    const saved = await Booking.findById(request.bookingId);
    expect(saved).toMatchObject({ totalAmount: 900, subtotalAmount: 1000, loyaltyDiscountAmount: 100, loyaltyPointsRedeemed: 200, depositAmount: 270 });
    // Nothing is taken until the deposit is paid.
    expect(await balanceOf(customer)).toBe(800);

    await acceptBooking(barber.userId, request.bookingId);
    await payDeposit(customer, request.bookingId);
    expect(await balanceOf(customer)).toBe(600);
    const [redeem] = await LoyaltyEntry.find({ type: "REDEEM" });
    expect(redeem).toMatchObject({ points: -200, key: `redeem:${request.bookingId}` });
    expect((await Payment.findOne({ bookingId: request.bookingId })).amount).toBe(270);

    // Paying again changes nothing.
    await payDeposit(customer, request.bookingId);
    expect(await balanceOf(customer)).toBe(600);
    expect(await LoyaltyEntry.countDocuments({ type: "REDEEM" })).toBe(1);

    later(4 * 60);
    const started = await startService(barber.userId, request.bookingId, true);
    expect(started.remainingAmount).toBe(630);
    const done = await completeService(barber.userId, request.bookingId, { customerPaid: true });
    expect(done).toMatchObject({ remainingAmount: 630, pointsAwarded: 9 });
    expect(await balanceOf(customer)).toBe(609);
    expect(await ledgerSum(customer)).toBe(609);
  });

  it("shows the discount in the customer's booking lists", async () => {
    const customer = await addCustomer(800);
    await paidWithPoints(customer);

    const { bookings } = await getMyBookings(String(customer), {});

    expect(bookings[0]).toMatchObject({ subtotal: 1000, discountAmount: 100, pointsRedeemed: 200, totalAmount: 900 });
  });

  it("uses a quote only once", async () => {
    const customer = await addCustomer(800);
    const quote = await quoteFor(customer, 200);
    const { bookingId } = await bookWith(customer, quote);
    await rejectBooking(barber.userId, bookingId, "Busy");

    const replay = await errorOf(bookWith(customer, quote));

    expect(replay).toMatchObject({ code: "QUOTE_ALREADY_USED", statusCode: 409 });
    expect(await Booking.countDocuments({})).toBe(1);
    expect(await balanceOf(customer)).toBe(800);
  });

  it("refuses a forged, foreign, changed, repriced or expired quote without writing anything", async () => {
    const customer = await addCustomer(800);
    const other = await addCustomer(800);
    const quote = await quoteFor(customer, 200);

    expect(await errorOf(bookWith(other, quote))).toMatchObject({ code: "QUOTE_INVALID" });
    expect(await errorOf(requestBookingWithTimer(String(customer), { ...selection(), quoteId: String(id()), redeemPoints: 200 })))
      .toMatchObject({ code: "QUOTE_INVALID" });
    expect(await errorOf(requestBookingWithTimer(String(customer), { ...selection(), quoteId: quote.quoteId, redeemPoints: 400 })))
      .toMatchObject({ code: "QUOTE_MISMATCH" });
    expect(await errorOf(bookWith(customer, quote, { startTime: "15:00" }))).toMatchObject({ code: "QUOTE_MISMATCH" });
    expect(await errorOf(requestBookingWithTimer(String(customer), { ...selection(), quoteId: quote.quoteId }))).not.toBeNull();

    await Service.updateOne({ _id: service._id }, { price: 1200 });
    expect(await errorOf(bookWith(customer, quote))).toMatchObject({ code: "PRICE_CHANGED", statusCode: 409 });
    await Service.updateOne({ _id: service._id }, { price: 1000 });

    later(6);
    expect(await errorOf(bookWith(customer, quote))).toMatchObject({ code: "QUOTE_EXPIRED", statusCode: 409 });

    expect(await Booking.countDocuments({})).toBe(0);
    expect(await balanceOf(customer)).toBe(800);
    expect(await LoyaltyEntry.countDocuments({ type: "REDEEM" })).toBe(0);
  });

  it("refuses points for a queue request, before anything is written", async () => {
    const [first, second] = [await addCustomer(0), await addCustomer(800)];
    await bookPlain(first); // the slot is now in progress
    const quote = await quoteFor(second, 200);

    const refused = await errorOf(bookWith(second, quote));

    expect(refused).toMatchObject({ code: "REDEMPTION_NOT_AVAILABLE_IN_QUEUE", statusCode: 409 });
    expect(await BookingQueue.countDocuments({})).toBe(0);
    expect((await LoyaltyQuote.findById(quote.quoteId)).consumedAt).toBeNull();
    // The same customer can still queue normally, without points.
    expect(await bookPlain(second)).toMatchObject({ queued: true });
  });

  it("cannot be paid when the customer no longer has the points", async () => {
    const customer = await addCustomer(200);
    const quote = await quoteFor(customer, 200);
    const { bookingId } = await bookWith(customer, quote);
    await acceptBooking(barber.userId, bookingId);
    await redeemPointsForBooking({ customerId: customer, bookingId: id(), points: 200 }); // spent elsewhere

    const refused = await errorOf(payDeposit(customer, bookingId));

    expect(refused).toMatchObject({ code: "INSUFFICIENT_POINTS", statusCode: 409 });
    expect(await statusOf(bookingId)).toBe("PENDING_CUSTOMER");
    expect(await Payment.countDocuments({ bookingId })).toBe(0);
    expect(await balanceOf(customer)).toBe(0);
  });

  it("gives the points back when the payment cannot be saved", async () => {
    const customer = await addCustomer(800);
    const quote = await quoteFor(customer, 200);
    const { bookingId } = await bookWith(customer, quote);
    await acceptBooking(barber.userId, bookingId);
    await Status.deleteOne({ type: "PAYMENT", name: "SUCCESS" }); // the payment write will fail

    expect((await errorOf(payDeposit(customer, bookingId))).message).toMatch(/STATUS_NOT_FOUND_SUCCESS/);

    expect(await balanceOf(customer)).toBe(800);
    expect(await statusOf(bookingId)).toBe("PENDING_CUSTOMER");
    expect(await ledgerSum(customer)).toBe(800);
    expect(await Payment.countDocuments({ bookingId })).toBe(0);
  });
});

describe("spending safely", () => {
  it("lets only one of two spends win when the balance covers one", async () => {
    const customer = await addCustomer(300);

    const results = await Promise.allSettled([
      redeemPointsForBooking({ customerId: customer, bookingId: id(), points: 200 }),
      redeemPointsForBooking({ customerId: customer, bookingId: id(), points: 200 }),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await balanceOf(customer)).toBe(100);
    expect(await LoyaltyEntry.countDocuments({ type: "REDEEM" })).toBe(1);
    expect(await ledgerSum(customer)).toBe(100);
  });

  it("takes the points of one booking once, however often it is called", async () => {
    const customer = await addCustomer(800);
    const bookingId = id();

    await Promise.all([1, 2, 3].map(() => redeemPointsForBooking({ customerId: customer, bookingId, points: 200 })));

    expect(await balanceOf(customer)).toBe(600);
    expect(await LoyaltyEntry.countDocuments({ type: "REDEEM" })).toBe(1);
  });

  it("returns points once only, and never when nothing was taken", async () => {
    const customer = await addCustomer(800);
    const bookingId = id();
    expect(await restoreRedeemedPoints(bookingId)).toBe(0);
    await redeemPointsForBooking({ customerId: customer, bookingId, points: 200 });

    expect(await restoreRedeemedPoints(bookingId)).toBe(200);
    expect(await restoreRedeemedPoints(bookingId)).toBe(0);

    expect(await balanceOf(customer)).toBe(800);
    expect(await ledgerSum(customer)).toBe(800);
  });

  it("keeps one customer's points away from another", async () => {
    const [a, b] = [await addCustomer(800), await addCustomer(0)];
    const quote = await quoteFor(a, 200);
    expect(await errorOf(bookWith(b, quote))).toMatchObject({ code: "QUOTE_INVALID" });
    expect(await errorOf(quoteFor(b, 200))).toMatchObject({ code: "INSUFFICIENT_POINTS" });
    expect((await getLoyaltySummary(b)).balance).toBe(0);
  });
});

describe("points after refunds and cancellations", () => {
  it("are returned when the barber rejects an off-peak booking, taken at booking time", async () => {
    const customer = await addCustomer(800);
    jest.setSystemTime(new Date(`${today()}T15:00:00.000Z`)); // 20:00 in Karachi: the barber is off duty
    const over = { date: tomorrow(), startTime: "11:00" };
    const quote = await quoteFor(customer, 200, over);

    const request = await bookWith(customer, quote, over);

    expect(request).toMatchObject({ status: "PENDING_BARBER_APPROVAL", totalAmount: 900, depositAmount: 270 });
    expect(await balanceOf(customer)).toBe(600);
    expect((await Payment.findOne({ bookingId: request.bookingId })).amount).toBe(270);

    await rejectBooking(barber.userId, request.bookingId, "Cannot come");

    expect((await Refund.findOne({ bookingId: request.bookingId })).amount).toBe(270);
    expect(await balanceOf(customer)).toBe(800);
    expect(await LoyaltyEntry.countDocuments({ type: "ADJUST", key: `restore:${request.bookingId}` })).toBe(1);
  });

  it("are returned when the owner cancels, but kept when the customer cancels a paid booking", async () => {
    const [first, second] = [await addCustomer(800), await addCustomer(800)];
    const byOwner = await paidWithPoints(first, 200, { startTime: "14:00" });
    const byCustomer = await paidWithPoints(second, 200, { startTime: "16:00" });
    expect(await balanceOf(first)).toBe(600);

    await ownerCancelBooking(ownerId, branchId, { bookingId: String(byOwner), reason: "No barber" });
    const cancelled = await cancelBooking(String(second), String(byCustomer), { reason: "Changed my mind" });

    expect(await balanceOf(first)).toBe(800);
    expect(cancelled.depositForfeited).toBe(true);
    expect(await balanceOf(second)).toBe(600);
    expect(await LoyaltyEntry.countDocuments({ key: `restore:${byCustomer}` })).toBe(0);
  });

  it("are returned when the customer rejects the barber's new time", async () => {
    const customer = await addCustomer(800);
    const bookingId = await paidWithPoints(customer);

    await barberRescheduleRequest(barber.userId, String(bookingId), { newStartTime: "15:00", reason: "Running late" });
    await customerRespondToReschedule(customer, String(bookingId), "REJECT");

    expect((await Refund.findOne({ bookingId })).amount).toBe(270);
    expect(await balanceOf(customer)).toBe(800);
  });

  it("keep the discount when the barber's new time is accepted", async () => {
    const customer = await addCustomer(800);
    const bookingId = await paidWithPoints(customer);

    await barberRescheduleRequest(barber.userId, String(bookingId), { newStartTime: "15:00", reason: "Running late" });
    await customerRespondToReschedule(customer, String(bookingId), "ACCEPT");

    expect(await Booking.findById(bookingId)).toMatchObject({ startTime: "15:00", totalAmount: 900, depositAmount: 270, loyaltyPointsRedeemed: 200 });
    expect(await balanceOf(customer)).toBe(600);
  });

  it("do not come back for a request that was never paid", async () => {
    const customer = await addCustomer(800);
    const quote = await quoteFor(customer, 200);
    const { bookingId } = await bookWith(customer, quote);

    await rejectBooking(barber.userId, bookingId, "Busy");

    expect(await balanceOf(customer)).toBe(800);
    expect(await LoyaltyEntry.countDocuments({})).toBe(1); // only the opening balance row
  });
});

describe("over HTTP", () => {
  let server;
  let base;
  let customer;

  beforeAll(async () => {
    process.env.JWT_ACCESS_SECRET ||= "test-secret";
    const app = express();
    app.use(express.json());
    app.use("/api/bookings", bookingRoute);
    await new Promise((resolve) => { server = app.listen(0, resolve); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const call = async (method, path, body) => {
    const token = jwt.sign({ id: String(customer), roles: [] }, process.env.JWT_ACCESS_SECRET);
    const response = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };

  it("quotes, books and pays with points, with the error envelope the app reads", async () => {
    customer = await addCustomer(800);

    const quote = await call("POST", "/api/bookings/quote", { ...selection(), redeemPoints: 200 });
    expect(quote.status).toBe(200);
    expect(quote.body.data).toMatchObject({ discountAmount: 100, totalAmount: 900, depositAmount: 270 });

    // Both fields are needed together.
    const half = await call("POST", "/api/bookings", { ...selection(), quoteId: quote.body.data.quoteId });
    expect(half.status).toBe(400);

    const booked = await call("POST", "/api/bookings", { ...selection(), quoteId: quote.body.data.quoteId, redeemPoints: 200 });
    expect(booked.status).toBe(201);
    expect(booked.body.data).toMatchObject({ totalAmount: 900, discountAmount: 100, pointsToRedeem: 200 });

    later(6);
    const expired = await call("POST", "/api/bookings/quote", { ...selection({ startTime: "16:00" }), redeemPoints: 700 });
    expect(expired.status).toBe(409);
    expect(expired.body).toMatchObject({ success: false, error: { code: "POINTS_EXCEED_DISCOUNT_CAP" } });
    expect(expired.body.message).toBe(expired.body.error.message);
  });

  it("answers QUOTE_EXPIRED and INSUFFICIENT_POINTS with status 409 in both places", async () => {
    customer = await addCustomer(800);
    const quote = await call("POST", "/api/bookings/quote", { ...selection(), redeemPoints: 200 });
    later(6);

    const expired = await call("POST", "/api/bookings", { ...selection(), quoteId: quote.body.data.quoteId, redeemPoints: 200 });

    expect(expired.status).toBe(409);
    expect(expired.body).toMatchObject({
      success: false,
      message: "Your quote expired. Check the discount again.",
      error: { code: "QUOTE_EXPIRED", message: "Your quote expired. Check the discount again." },
    });

    const poor = await addCustomer(0);
    customer = poor;
    const none = await call("POST", "/api/bookings/quote", { ...selection({ startTime: "17:00" }), redeemPoints: 200 });
    expect(none.status).toBe(409);
    expect(none.body.error.code).toBe("INSUFFICIENT_POINTS");
  });
});
