// End-to-end booking journeys (phase 12). Each test runs a whole story through
// the real services, the way the apps do, instead of checking one rule.
import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import BookingQueue from "../../model/bookingQueueModel.js";
import Status from "../../model/statusModel.js";
import Payment from "../../model/paymentModel.js";
import Refund from "../../model/refundModel.js";
import Notification from "../../model/notificationModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import LoyaltyEntry from "../../model/loyaltyEntryModel.js";
import Service from "../../model/serviceModel.js";
import User from "../../model/userModel.js";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";

import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";
import {
  acceptBooking,
  rejectBooking,
  payDeposit,
} from "../../services/booking/bookingActionService.js";
import { runQueueCycle } from "../../services/booking/queuePromotionService.js";
import { cancelBooking } from "../../services/booking/cancelBookingService.js";
import {
  barberRescheduleRequest,
  customerRespondToReschedule,
  expireReschedules,
} from "../../services/booking/barberRescheduleService.js";
import {
  startService,
  completeService,
  markNoShow,
} from "../../services/barber/barberOperationService.js";
import {
  substituteBarberBooking,
  ownerCancelBooking,
} from "../../services/owner/ownerSubstituteService.js";
import { processUnassignedBookings } from "../../services/booking/unassignedBookingService.js";
import { calculateCustomerRiskScore } from "../../services/customer/riskStoreService.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const id = () => new mongoose.Types.ObjectId();
// onDutyClock pins 10:00 Karachi today.
const today = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const day = (offset) =>
  new Date(new Date(`${today()}T00:00:00.000Z`).getTime() + offset * 86400000)
    .toISOString()
    .slice(0, 10);
const later = (minutes) => jest.setSystemTime(Date.now() + minutes * 60 * 1000);
const karachi = (date, time) => new Date(`${date}T${time}:00.000+05:00`);

let ownerId;
let branchId;
let barber;
let service;

const addUser = async (name) => {
  const _id = id();
  await User.collection.insertOne({
    _id,
    name,
    email: `${_id}@test.local`,
    phone: String(_id).slice(-11),
    deletedAt: null,
  });
  return _id;
};

const addBarber = async (name) => {
  const userId = await addUser(name);
  const profile = await BarberProfile.create({
    userId,
    currentBranchId: branchId,
    isAvailable: true,
  });
  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: profile._id,
      dayOfWeek,
      startTime: "09:00",
      endTime: "18:00",
      isWorkingDay: true,
    })),
  );
  return profile;
};

beforeEach(async () => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  await Status.insertMany([
    ...[
      "PENDING_BARBER",
      "PENDING_CUSTOMER",
      "PENDING_BARBER_APPROVAL",
      "PENDING_CUSTOMER_RESCHEDULE",
      "CONFIRMED",
      "IN_PROGRESS",
      "COMPLETED",
      "CANCELLED",
      "REJECTED",
      "EXPIRED",
      "NO_SHOW",
    ].map((name) => ({ name, type: "BOOKING" })),
    ...["WAITING", "PROMOTED", "EXPIRED"].map((name) => ({ name, type: "QUEUE" })),
    { name: "SUCCESS", type: "PAYMENT" },
    { name: "PENDING", type: "REFUND" },
  ]);
  await Booking.init();
  await LoyaltyEntry.init();

  ownerId = id();
  branchId = id();
  await insertApprovedBranch(branchId, { ownerId });
  barber = await addBarber("Barber A");
  service = await Service.create({
    branchId,
    categoryId: id(),
    name: "Haircut",
    price: 1000,
    durationMinutes: 30,
    isActive: true,
  });
});

const newCustomer = () => addUser("Customer");

const book = (customer, startTime, date = today(), profile = barber) =>
  requestBookingWithTimer(String(customer), {
    barberProfileId: String(profile._id),
    serviceIds: [String(service._id)],
    date,
    startTime,
  });

// Request, accept, pay: a confirmed booking.
const confirmed = async (customer, startTime, date = today(), profile = barber) => {
  const { bookingId } = await book(customer, startTime, date, profile);
  await acceptBooking(profile.userId, bookingId);
  await payDeposit(customer, bookingId);
  return bookingId;
};

const statusOf = async (bookingId) =>
  (await Booking.findById(bookingId).populate("statusId")).statusId.name;
const typesFor = async (userId) =>
  (await Notification.find({ userId })).map((n) => n.type).sort();
const errorOf = (promise) => promise.then(() => null, (e) => e);

describe("a normal visit", () => {
  it("goes from request to completed with the cash remainder and points", async () => {
    const customer = await newCustomer();

    const request = await book(customer, "14:00");
    expect(request.status).toBe("PENDING_BARBER");
    expect(await typesFor(barber.userId)).toEqual(["BOOKING_REQUEST"]);

    await acceptBooking(barber.userId, request.bookingId);
    expect(await statusOf(request.bookingId)).toBe("PENDING_CUSTOMER");

    await payDeposit(customer, request.bookingId);
    expect(await statusOf(request.bookingId)).toBe("CONFIRMED");
    const deposit = await Payment.findOne({ bookingId: request.bookingId, kind: "DEPOSIT" });
    expect(deposit.amount).toBe(300);

    // Too early to start, then the appointment time arrives.
    expect((await errorOf(startService(barber.userId, request.bookingId, true))).message).toBe(
      "TOO_EARLY_TO_START",
    );
    later(4 * 60);
    const started = await startService(barber.userId, request.bookingId, true);
    expect(started).toMatchObject({ status: "IN_PROGRESS", remainingAmount: 700 });

    const done = await completeService(barber.userId, request.bookingId, { customerPaid: true });
    expect(done).toMatchObject({ status: "COMPLETED", remainingPaid: true, remainingAmount: 700 });
    expect(done.pointsAwarded).toBeGreaterThan(0);

    const cash = await Payment.findOne({ bookingId: request.bookingId, kind: "REMAINING" });
    expect(cash).toMatchObject({ amount: 700, paymentGateway: "CASH" });
    expect(await LoyaltyEntry.countDocuments({ customerId: customer })).toBe(1);
    expect(await typesFor(customer)).toEqual([
      "APPOINTMENT_REMINDER_1H",
      "BOOKING_ACCEPTED",
      "BOOKING_COMPLETED",
      "BOOKING_CONFIRMED",
    ]);

    // Pressing complete again changes nothing.
    await completeService(barber.userId, request.bookingId, { customerPaid: true });
    expect(await LoyaltyEntry.countDocuments({ customerId: customer })).toBe(1);
    expect(await Payment.countDocuments({ bookingId: request.bookingId })).toBe(2);
  });

  it("completes without points when the customer did not pay the rest", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "11:00");
    later(61);
    await startService(barber.userId, bookingId, true);

    const done = await completeService(barber.userId, bookingId, { customerPaid: false });

    expect(done).toMatchObject({ remainingPaid: false, remainingAmount: 700, pointsAwarded: 0 });
    expect(await statusOf(bookingId)).toBe("COMPLETED");
    expect(await Payment.countDocuments({ bookingId, kind: "REMAINING" })).toBe(0);
    expect(await LoyaltyEntry.countDocuments({ customerId: customer })).toBe(0);
    const [note] = await Notification.find({ userId: customer, type: "BOOKING_COMPLETED" });
    expect(note.message).toMatch(/PKR 700 is still unpaid/);
  });

  it("asks the barber to say whether the rest was paid", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "11:00");
    later(61);
    await startService(barber.userId, bookingId, true);

    expect((await errorOf(completeService(barber.userId, bookingId))).message).toBe(
      "PAYMENT_CONFIRMATION_REQUIRED",
    );
  });
});

describe("requests that do not go through", () => {
  it("frees the slot for the next customer when the barber rejects", async () => {
    const [first, second] = [await newCustomer(), await newCustomer()];
    const { bookingId } = await book(first, "14:00");
    await book(second, "14:00");

    await rejectBooking(barber.userId, bookingId, "Busy");

    expect(await statusOf(bookingId)).toBe("REJECTED");
    expect((await Notification.findOne({ userId: first, type: "BOOKING_REJECTED" })).message).toMatch(
      /Reason: Busy\./,
    );
    const next = await Booking.findOne({ customerId: second });
    expect(next).toBeTruthy();
    await acceptBooking(barber.userId, next._id);
    await payDeposit(second, next._id);
    expect(await statusOf(next._id)).toBe("CONFIRMED");
  });

  it("expires an accepted request that is not paid in 3 minutes and moves the queue", async () => {
    const [first, second] = [await newCustomer(), await newCustomer()];
    const { bookingId } = await book(first, "14:00");
    await book(second, "14:00");
    await acceptBooking(barber.userId, bookingId);

    later(4);
    await runQueueCycle();

    expect(await statusOf(bookingId)).toBe("EXPIRED");
    expect(await Payment.countDocuments({ bookingId })).toBe(0);
    expect(await Refund.countDocuments({})).toBe(0);
    expect((await Booking.findOne({ customerId: second }).populate("statusId")).statusId.name).toBe(
      "PENDING_BARBER",
    );
    expect((await errorOf(payDeposit(first, bookingId))).message).toMatch(/TIMER_EXPIRED|expired|INVALID_STATE/i);
  });
});

describe("after hours (off-peak)", () => {
  const afterHours = () => jest.setSystemTime(karachi(today(), "20:00"));

  it("is paid first, accepted by the barber and attended the next day", async () => {
    const customer = await newCustomer();
    afterHours();

    const request = await book(customer, "11:00", day(1));
    expect(request).toMatchObject({ status: "PENDING_BARBER_APPROVAL", bookingFlow: "OFF_PEAK" });
    expect((await Payment.findOne({ bookingId: request.bookingId })).amount).toBe(300);

    await acceptBooking(barber.userId, request.bookingId);
    expect(await statusOf(request.bookingId)).toBe("CONFIRMED");

    jest.setSystemTime(karachi(day(1), "11:05"));
    await startService(barber.userId, request.bookingId, true);
    const done = await completeService(barber.userId, request.bookingId, { customerPaid: true });
    expect(done.status).toBe("COMPLETED");
  });

  it("refunds the whole deposit when the barber rejects", async () => {
    const customer = await newCustomer();
    afterHours();
    const { bookingId } = await book(customer, "11:00", day(1));

    await rejectBooking(barber.userId, bookingId, "Cannot come");

    expect(await statusOf(bookingId)).toBe("REJECTED");
    expect((await Refund.findOne({ bookingId })).amount).toBe(300);
    expect((await Notification.findOne({ userId: customer, type: "OFF_PEAK_REJECTED" })).message).toMatch(
      /Reason: Cannot come\./,
    );
  });
});

describe("barber reschedule", () => {
  const propose = (bookingId) =>
    barberRescheduleRequest(barber.userId, String(bookingId), {
      newStartTime: "15:00",
      reason: "Running late today",
    });

  it("moves the appointment when the customer accepts, then the visit happens", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "14:00");

    await propose(bookingId);
    expect(await statusOf(bookingId)).toBe("PENDING_CUSTOMER_RESCHEDULE");
    expect((await Notification.findOne({ userId: customer, type: "RESCHEDULE_REQUESTED" })).message).toMatch(
      /Reason: Running late today\./,
    );

    await customerRespondToReschedule(customer, String(bookingId), "ACCEPT");
    const moved = await Booking.findById(bookingId).populate("statusId");
    expect(moved.statusId.name).toBe("CONFIRMED");
    expect(moved.startTime).toBe("15:00");

    later(5 * 60 + 1);
    await startService(barber.userId, bookingId, true);
    expect((await completeService(barber.userId, bookingId, { customerPaid: true })).status).toBe(
      "COMPLETED",
    );
  });

  it("cancels with a full refund when the customer rejects", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "14:00");
    await propose(bookingId);

    await customerRespondToReschedule(customer, String(bookingId), "REJECT");

    expect(await statusOf(bookingId)).toBe("CANCELLED");
    expect((await Refund.findOne({ bookingId })).amount).toBe(300);
  });

  it("keeps the old time when the customer does not answer", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "14:00");
    await propose(bookingId);

    later(6);
    await expireReschedules();

    const kept = await Booking.findById(bookingId).populate("statusId");
    expect(kept.statusId.name).toBe("CONFIRMED");
    expect(kept.startTime).toBe("14:00");
    expect(await Refund.countDocuments({})).toBe(0);
  });
});

describe("customer cancellation and no-show", () => {
  it("loses nothing before paying", async () => {
    const customer = await newCustomer();
    const { bookingId } = await book(customer, "14:00");
    await acceptBooking(barber.userId, bookingId);

    const result = await cancelBooking(String(customer), String(bookingId), { reason: "Changed my mind" });

    expect(result).toMatchObject({ status: "CANCELLED", depositForfeited: false, depositRefunded: false });
    expect(await Payment.countDocuments({ bookingId })).toBe(0);
  });

  it("forfeits the deposit once paid and lets the customer book again", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "14:00");

    const result = await cancelBooking(String(customer), String(bookingId), { reason: "Plans changed" });

    expect(result).toMatchObject({ isLateCancel: false, depositForfeited: true, forfeitedAmount: 300 });
    expect(await Refund.countDocuments({ bookingId })).toBe(0);
    expect((await Payment.findOne({ bookingId })).forfeitedAt).toBeInstanceOf(Date);
    expect(await typesFor(barber.userId)).toContain("BOOKING_CANCELLED");
    await expect(book(customer, "16:00")).resolves.toMatchObject({ status: "PENDING_BARBER" });
  });

  it("raises the no-show risk after a late cancel", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "10:30");
    const before = await calculateCustomerRiskScore(customer);

    const result = await cancelBooking(String(customer), String(bookingId), { reason: "Sorry" });

    expect(result.isLateCancel).toBe(true);
    expect(await calculateCustomerRiskScore(customer)).toBeGreaterThan(before);
  });

  it("marks a no-show only after the grace time and keeps the deposit", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "11:00");
    const before = await calculateCustomerRiskScore(customer);

    later(60);
    expect((await errorOf(markNoShow(barber.userId, bookingId))).message).toBe("TOO_EARLY_FOR_NO_SHOW");
    later(10);
    const result = await markNoShow(barber.userId, bookingId);

    expect(result).toMatchObject({ status: "NO_SHOW", depositForfeited: true, forfeitedAmount: 300 });
    expect(await Refund.countDocuments({ bookingId })).toBe(0);
    expect(await typesFor(customer)).toContain("BOOKING_NO_SHOW");
    expect(await calculateCustomerRiskScore(customer)).toBeGreaterThan(before);
  });
});

describe("a barber who cannot work", () => {
  const unavailableToday = () =>
    BarberProfile.updateOne(
      { _id: barber._id },
      {
        unavailableFrom: new Date(`${today()}T00:00:00.000Z`),
        unavailableTo: new Date(`${today()}T00:00:00.000Z`),
        unavailabilityReason: "Ill",
      },
    );

  it("is covered by a substitute, or cancelled and refunded when nobody is assigned", async () => {
    const [first, second] = [await newCustomer(), await newCustomer()];
    const substituteBarber = await addBarber("Barber B");
    const covered = await confirmed(first, "13:30");
    const forgotten = await confirmed(second, "16:30");
    await unavailableToday();

    // 3.5 hours before: the owner is reminded, nothing is cancelled yet.
    await processUnassignedBookings();
    expect(await typesFor(ownerId)).toEqual(["SUBSTITUTE_NEEDED"]);
    expect(await statusOf(covered)).toBe("CONFIRMED");

    // The owner assigns a substitute; the customer is told and may cancel for a refund.
    await substituteBarberBooking(ownerId, branchId, {
      bookingId: String(covered),
      substituteBarberProfileId: String(substituteBarber._id),
      reason: "Barber is ill",
    });
    expect(String((await Booking.findById(covered)).barberId)).toBe(String(substituteBarber.userId));
    expect(await typesFor(first)).toContain("BOOKING_SUBSTITUTED");

    const cancelled = await cancelBooking(String(first), String(covered), { reason: "Prefer my barber" });
    expect(cancelled).toMatchObject({ depositRefunded: true, refundedAmount: 300 });
    expect((await Refund.findOne({ bookingId: covered })).amount).toBe(300);

    // The second booking is left alone: 2 hours before the start it is cancelled and refunded.
    later(271);
    await processUnassignedBookings();
    expect(await statusOf(forgotten)).toBe("CANCELLED");
    expect((await Refund.findOne({ bookingId: forgotten })).amount).toBe(300);
    expect(await typesFor(second)).toContain("BOOKING_CANCELLED_BY_SALON");
    expect(await typesFor(ownerId)).toContain("BOOKING_AUTO_CANCELLED");
  });

  it("lets the owner cancel with a full refund when no substitute is free", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "14:00");

    await ownerCancelBooking(ownerId, branchId, { bookingId: String(bookingId), reason: "No barber" });

    expect(await statusOf(bookingId)).toBe("CANCELLED");
    expect((await Refund.findOne({ bookingId })).amount).toBe(300);
  });
});

describe("things happening twice or at once", () => {
  it("pays the deposit once even if the button is pressed twice together", async () => {
    const customer = await newCustomer();
    const { bookingId } = await book(customer, "14:00");
    await acceptBooking(barber.userId, bookingId);

    const results = await Promise.all([payDeposit(customer, bookingId), payDeposit(customer, bookingId)]);

    expect(results.every((r) => r.status === "CONFIRMED" || r.success !== false)).toBe(true);
    expect(await Payment.countDocuments({ bookingId })).toBe(1);
    expect(await statusOf(bookingId)).toBe("CONFIRMED");
  });

  it("gives one of two simultaneous requests the slot and queues the other", async () => {
    const [first, second] = [await newCustomer(), await newCustomer()];

    const results = await Promise.all([book(first, "14:00"), book(second, "14:00")]);

    expect(results.filter((r) => r.queued)).toHaveLength(1);
    expect(await Booking.countDocuments({})).toBe(1);
    expect(await BookingQueue.countDocuments({})).toBe(1);
  });

  it("completes once and awards points once when the barber presses twice", async () => {
    const customer = await newCustomer();
    const bookingId = await confirmed(customer, "11:00");
    later(61);
    await startService(barber.userId, bookingId, true);

    await Promise.all([
      completeService(barber.userId, bookingId, { customerPaid: true }),
      completeService(barber.userId, bookingId, { customerPaid: true }),
    ]);

    expect(await LoyaltyEntry.countDocuments({ customerId: customer })).toBe(1);
    expect(await Payment.countDocuments({ bookingId, kind: "REMAINING" })).toBe(1);
  });
});
