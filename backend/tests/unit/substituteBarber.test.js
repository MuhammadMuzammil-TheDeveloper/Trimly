import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Payment from "../../model/paymentModel.js";
import Refund from "../../model/refundModel.js";
import Notification from "../../model/notificationModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import Conversation from "../../model/conversationModel.js";
import User from "../../model/userModel.js";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";

import {
  substituteBarberBooking,
  getSubstituteOptions,
  listBookingsNeedingSubstitute,
  ownerCancelBooking,
} from "../../services/owner/ownerSubstituteService.js";
import { removeBarberFromSalon } from "../../services/owner/ownerSalonBarberService.js";
import { processUnassignedBookings } from "../../services/booking/unassignedBookingService.js";
import { cancelBooking } from "../../services/booking/cancelBookingService.js";
import { calculateRefund } from "../../services/booking/calculateRefundService.js";
import { substituteBookingSchema } from "../../validation/owner/barberManagementValidation.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const id = () => new mongoose.Types.ObjectId();

// The suite clock is fixed to 10:00 (Asia/Karachi) today.
const today = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
const plusDays = (n) =>
  new Date(new Date(`${today}T00:00:00.000Z`).getTime() + n * 86400000)
    .toISOString()
    .slice(0, 10);
const D1 = plusDays(3);
const asDate = (day) => new Date(`${day}T00:00:00.000Z`);

let ownerId;
let branchId;
let customerId;
let status;
let A; // the barber who cannot serve
let B; // a free barber
let C; // a busy barber
let reasonText = "Barber is ill";

const makeBarber = async (name, branch = branchId) => {
  const userId = id();
  await User.collection.insertOne({
    _id: userId,
    name,
    email: `${userId}@test.local`,
    phone: String(userId).slice(-11),
    deletedAt: null,
  });
  const profile = await BarberProfile.create({
    userId,
    currentBranchId: branch,
    isAvailable: true,
    avgRating: 4,
    ratingCount: 10,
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

const seed = async () => {
  const docs = await Status.insertMany([
    ...[
      "PENDING_BARBER",
      "PENDING_BARBER_APPROVAL",
      "CONFIRMED",
      "COMPLETED",
      "CANCELLED",
      "IN_PROGRESS",
    ].map((name) => ({ name, type: "BOOKING" })),
    { name: "PENDING", type: "REFUND" },
    { name: "SUCCESS", type: "PAYMENT" },
  ]);
  status = Object.fromEntries(docs.filter((s) => s.type === "BOOKING").map((s) => [s.name, s]));

  ownerId = id();
  branchId = id();
  await insertApprovedBranch(branchId, { ownerId });
  customerId = id();
  await User.collection.insertOne({
    _id: customerId,
    name: "Customer",
    email: `${customerId}@test.local`,
    phone: String(customerId).slice(-11),
    deletedAt: null,
  });
  A = await makeBarber("Barber A");
  B = await makeBarber("Barber B");
  C = await makeBarber("Barber C");
};

let codes = 0;
const makeBooking = (over = {}) =>
  Booking.create({
    appointmentCode: `TRM-S${++codes}`,
    customerId,
    barberId: A.userId,
    branchId,
    statusId: status.CONFIRMED._id,
    bookingDate: asDate(D1),
    startTime: "10:00",
    endTime: "10:45",
    services: [{ serviceId: id(), name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 1000,
    depositAmount: 300,
    ...over,
  });

const substitute = (booking, to = B, reason = reasonText, owner = ownerId, branch = branchId) =>
  substituteBarberBooking(owner, branch, {
    bookingId: String(booking._id),
    substituteBarberProfileId: String(to._id),
    reason,
  });

const rejects = async (promise, code) => {
  const error = await promise.then(
    () => null,
    (e) => e,
  );
  expect(error?.message).toBe(code);
  return error;
};

const noticesFor = (userId, type) => Notification.find({ userId, type });
const reload = (booking) => Booking.findById(booking._id).populate("statusId");
const unavailableToday = (profile, from = today, to = today) =>
  BarberProfile.updateOne(
    { _id: profile._id },
    { unavailableFrom: asDate(from), unavailableTo: asDate(to), unavailabilityReason: "Ill" },
  );

beforeEach(async () => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  await seed();
});

describe("substituting the barber", () => {
  it("gives the booking to the new barber at once and keeps it confirmed", async () => {
    const booking = await makeBooking();

    const result = await substitute(booking);

    expect(result.booking.status).toBe("CONFIRMED");
    expect(String(result.booking.barber.barberUserId)).toBe(String(B.userId));
    const saved = await reload(booking);
    expect(String(saved.barberId)).toBe(String(B.userId));
    expect(saved.statusId.name).toBe("CONFIRMED");
    expect(String(saved.substitutedFromBarberId)).toBe(String(A.userId));
    expect(saved.substitutedAt).toBeInstanceOf(Date);
    expect(saved.substituteReason).toBe(reasonText);
    // No new payment: the paid deposit stays as it is.
    expect(await Payment.countDocuments({ bookingId: booking._id })).toBe(0);
  });

  it("tells the customer, the new barber and the old barber", async () => {
    const booking = await makeBooking();

    await substitute(booking);

    const [customerNote] = await noticesFor(customerId, "BOOKING_SUBSTITUTED");
    expect(customerNote.message).toMatch(/changed your barber .* to Barber B/);
    expect(customerNote.message).toMatch(/Reason: Barber is ill\./);
    expect(customerNote.message).toMatch(/cancel up to 1 hour before/);
    expect(await noticesFor(B.userId, "BOOKING_ASSIGNED")).toHaveLength(1);
    expect(await noticesFor(A.userId, "BOOKING_REASSIGNED")).toHaveLength(1);
  });

  it("confirms an unanswered off-peak booking so nobody has to accept it", async () => {
    const booking = await makeBooking({
      statusId: status.PENDING_BARBER_APPROVAL._id,
      isOffPeakBooking: true,
    });

    await substitute(booking);

    expect((await reload(booking)).statusId.name).toBe("CONFIRMED");
  });

  it("moves the chat: the old barber leaves, the new barber joins", async () => {
    const booking = await makeBooking();
    await Conversation.create({
      bookingId: booking._id,
      participants: [customerId, A.userId],
    });

    await substitute(booking);

    const chat = await Conversation.findOne({ bookingId: booking._id });
    const members = chat.participants.map(String);
    expect(members).toContain(String(B.userId));
    expect(members).toContain(String(customerId));
    expect(members).not.toContain(String(A.userId));
  });

  it("can be done again when the new barber also drops out", async () => {
    const booking = await makeBooking();
    await substitute(booking);

    await substitute(booking, C, "Second change");

    const saved = await reload(booking);
    expect(String(saved.barberId)).toBe(String(C.userId));
    expect(String(saved.substitutedFromBarberId)).toBe(String(B.userId));
    const [note] = await noticesFor(customerId, "BOOKING_SUBSTITUTED");
    expect(note.message).toMatch(/to Barber C/);
  });

  it("refuses bookings that are not paid and waiting", async () => {
    const cancelled = await makeBooking({ statusId: status.CANCELLED._id });
    const unpaid = await makeBooking({
      statusId: status.PENDING_BARBER._id,
      startTime: "12:00",
      endTime: "12:45",
    });
    const running = await makeBooking({
      statusId: status.IN_PROGRESS._id,
      startTime: "14:00",
      endTime: "14:45",
    });

    await rejects(substitute(cancelled), "INVALID_STATE");
    await rejects(substitute(unpaid), "INVALID_STATE");
    await rejects(substitute(running), "INVALID_STATE");
  });

  it("refuses an appointment that has already started", async () => {
    const started = await makeBooking({
      bookingDate: asDate(today),
      startTime: "09:00",
      endTime: "09:45",
    });
    await rejects(substitute(started), "ALREADY_STARTED");
  });

  it("refuses the same barber, and barbers or salons that are not the owner's", async () => {
    const booking = await makeBooking();
    await rejects(substitute(booking, A), "SAME_BARBER");

    const otherBranch = id();
    await insertApprovedBranch(otherBranch, { ownerId: id() });
    const outsider = await makeBarber("Outsider", otherBranch);
    await rejects(substitute(booking, outsider), "UNAUTHORIZED");
    await rejects(substitute(booking, B, reasonText, id()), "UNAUTHORIZED");
  });

  it("refuses a barber who cannot take that time and says why", async () => {
    const booking = await makeBooking();
    await makeBooking({ barberId: B.userId });
    const busy = await rejects(substitute(booking, B), "SUBSTITUTE_BARBER_UNAVAILABLE");
    expect(busy.details.reason).toBe("NEW_SLOT_NOT_AVAILABLE");
    expect((await reload(booking)).barberId.toString()).toBe(String(A.userId));

    await BarberProfile.updateOne(
      { _id: C._id },
      { unavailableFrom: asDate(D1), unavailableTo: asDate(D1) },
    );
    const away = await rejects(substitute(booking, C), "SUBSTITUTE_BARBER_UNAVAILABLE");
    expect(away.details.reason).toBe("BARBER_UNAVAILABLE_ON_DATE");
  });

  it("needs a real reason in the request", () => {
    const body = {
      branchId: String(id()),
      bookingId: String(id()),
      substituteBarberProfileId: String(id()),
    };
    expect(substituteBookingSchema.validate({ ...body, reason: "Barber is ill" }).error).toBeUndefined();
    expect(substituteBookingSchema.validate(body).error).toBeDefined();
    expect(substituteBookingSchema.validate({ ...body, reason: "ab" }).error).toBeDefined();
    const { branchId: _omit, ...withoutBranch } = body;
    expect(substituteBookingSchema.validate({ ...withoutBranch, reason: "Barber is ill" }).error).toBeDefined();
  });
});

describe("recommended barbers", () => {
  it("lists free barbers first, the customer's earlier barber on top, and says why others cannot", async () => {
    const booking = await makeBooking();
    await makeBooking({ barberId: C.userId }); // C is busy at that time
    await Booking.create({
      appointmentCode: "TRM-OLD",
      customerId,
      barberId: B.userId,
      branchId,
      statusId: status.COMPLETED._id,
      bookingDate: asDate(plusDays(-10)),
      startTime: "10:00",
      endTime: "10:45",
      services: [{ serviceId: id(), name: "Haircut", price: 800, durationMinutes: 30 }],
      totalAmount: 1000,
      depositAmount: 300,
    });
    const D = await makeBarber("Barber D");
    await BarberProfile.updateOne({ _id: D._id }, { avgRating: 5, ratingCount: 50 });

    const { options } = await getSubstituteOptions(ownerId, branchId, String(booking._id));

    expect(options.map((o) => o.name)).toEqual(["Barber B", "Barber D", "Barber C"]);
    expect(options[0]).toMatchObject({ available: true, previousVisits: 1 });
    expect(options[0].why.join(" ")).toMatch(/Served this customer 1 time before/);
    expect(options[1]).toMatchObject({ available: true, previousVisits: 0 });
    expect(options[2]).toMatchObject({
      available: false,
      reasonCode: "NEW_SLOT_NOT_AVAILABLE",
      reason: "Already has a booking at that time",
    });
    expect(options.some((o) => o.name === "Barber A")).toBe(false);
  });
});

describe("bookings that need a substitute", () => {
  it("lists bookings of an unavailable barber with the automatic cancel time", async () => {
    await unavailableToday(A, D1, D1);
    const needs = await makeBooking();
    await makeBooking({ barberId: B.userId, startTime: "12:00", endTime: "12:45" });

    const { count, bookings } = await listBookingsNeedingSubstitute(ownerId, branchId);

    expect(count).toBe(1);
    expect(String(bookings[0].bookingId)).toBe(String(needs._id));
    expect(bookings[0].reason).toBe("BARBER_UNAVAILABLE");
    expect(bookings[0].autoCancelAt.toISOString()).toBe(
      new Date(`${D1}T08:00:00+05:00`).toISOString(),
    );
  });

  it("stops listing a booking once it has a substitute", async () => {
    await unavailableToday(A, D1, D1);
    const booking = await makeBooking();
    await substitute(booking);

    expect((await listBookingsNeedingSubstitute(ownerId, branchId)).count).toBe(0);
  });

  it("lists every upcoming booking of one barber when asked, before removing them", async () => {
    await makeBooking();
    await makeBooking({ startTime: "13:00", endTime: "13:45" });
    await makeBooking({ statusId: status.CANCELLED._id, startTime: "15:00", endTime: "15:45" });

    const { count } = await listBookingsNeedingSubstitute(ownerId, branchId, {
      barberProfileId: String(A._id),
    });
    expect(count).toBe(2);
  });
});

describe("removing a barber", () => {
  it("is refused while the barber has upcoming bookings, then allowed", async () => {
    const booking = await makeBooking();

    const error = await rejects(
      removeBarberFromSalon(ownerId, branchId, String(A._id), "Left the job"),
      "BARBER_HAS_UPCOMING_BOOKINGS",
    );
    expect(error.details.count).toBe(1);

    await substitute(booking);
    const profile = await removeBarberFromSalon(ownerId, branchId, String(A._id), "Left the job");
    expect(profile.currentBranchId).toBeNull();
  });
});

describe("owner cancels when nobody can take the booking", () => {
  it("refunds the whole deposit and tells the customer", async () => {
    const booking = await makeBooking();

    const result = await ownerCancelBooking(ownerId, branchId, {
      bookingId: String(booking._id),
      reason: "No barber available",
    });

    expect(result.refundedAmount).toBe(300);
    const saved = await reload(booking);
    expect(saved.statusId.name).toBe("CANCELLED");
    expect(saved.cancelReason).toBe("No barber available");
    const [refund] = await Refund.find({ bookingId: booking._id });
    expect(refund.amount).toBe(300);
    const [note] = await noticesFor(customerId, "BOOKING_CANCELLED_BY_SALON");
    expect(note.message).toMatch(/refunded in full/);
    expect(note.message).toMatch(/Reason: No barber available\./);
  });

  it("refuses another owner's booking and one that is already cancelled", async () => {
    const booking = await makeBooking();
    await rejects(
      ownerCancelBooking(id(), branchId, { bookingId: String(booking._id), reason: "x y z" }),
      "UNAUTHORIZED",
    );
    await ownerCancelBooking(ownerId, branchId, { bookingId: String(booking._id), reason: "x y z" });
    await rejects(
      ownerCancelBooking(ownerId, branchId, { bookingId: String(booking._id), reason: "x y z" }),
      "INVALID_STATE",
    );
    expect(await Refund.countDocuments({ bookingId: booking._id })).toBe(1);
  });
});

describe("customer cancels after the barber was changed", () => {
  it("gets the whole deposit back when cancelling more than an hour ahead", async () => {
    const booking = await makeBooking();
    await substitute(booking);

    const estimate = await calculateRefund(customerId, String(booking._id));
    expect(estimate).toMatchObject({ refundPercentage: 100, estimatedRefundAmount: 300, forfeitedAmount: 0 });

    const result = await cancelBooking(String(customerId), String(booking._id), { reason: "Not happy" });

    expect(result).toMatchObject({
      status: "CANCELLED",
      isLateCancel: false,
      depositForfeited: false,
      depositRefunded: true,
      refundedAmount: 300,
    });
    const [refund] = await Refund.find({ bookingId: booking._id });
    expect(refund.amount).toBe(300);
    const payment = await Payment.findOne({ bookingId: booking._id });
    expect(payment.forfeitedAt).toBeNull();
  });

  it("loses the deposit as a late cancel inside the last hour", async () => {
    const booking = await makeBooking({
      bookingDate: asDate(today),
      startTime: "10:30",
      endTime: "11:15",
    });
    await substitute(booking);

    const result = await cancelBooking(String(customerId), String(booking._id), { reason: "Too late" });

    expect(result).toMatchObject({ isLateCancel: true, depositForfeited: true, depositRefunded: false });
    expect(await Refund.countDocuments({ bookingId: booking._id })).toBe(0);
    expect((await reload(booking)).cancelReason).toMatch(/^LATE_CANCEL:/);
  });

  it("still loses the deposit when the barber was never changed", async () => {
    const booking = await makeBooking();

    const result = await cancelBooking(String(customerId), String(booking._id), { reason: "Changed mind" });

    expect(result).toMatchObject({ depositForfeited: true, depositRefunded: false });
    expect(await Refund.countDocuments({ bookingId: booking._id })).toBe(0);
  });
});

describe("no substitute assigned in time", () => {
  const todayBooking = (startTime, endTime, over = {}) =>
    makeBooking({ bookingDate: asDate(today), startTime, endTime, ...over });

  it("reminds the owner once, 4 hours before, and does not cancel yet", async () => {
    await unavailableToday(A);
    const booking = await todayBooking("13:30", "14:15"); // 3.5 hours away

    await processUnassignedBookings();
    await processUnassignedBookings();

    const notes = await noticesFor(ownerId, "SUBSTITUTE_NEEDED");
    expect(notes).toHaveLength(1);
    expect(notes[0].message).toMatch(/cancelled and refunded automatically at 11:30/);
    expect(notes[0].data.branchId).toBe(String(branchId));
    expect((await reload(booking)).statusId.name).toBe("CONFIRMED");
  });

  it("cancels with a full refund 2 hours before and tells everyone", async () => {
    await unavailableToday(A);
    const booking = await todayBooking("11:45", "12:30"); // 1h45 away

    await processUnassignedBookings();

    const saved = await reload(booking);
    expect(saved.statusId.name).toBe("CANCELLED");
    expect(saved.isActive).toBe(false);
    const [refund] = await Refund.find({ bookingId: booking._id });
    expect(refund.amount).toBe(300);
    expect(await noticesFor(customerId, "BOOKING_CANCELLED_BY_SALON")).toHaveLength(1);
    expect(await noticesFor(ownerId, "BOOKING_AUTO_CANCELLED")).toHaveLength(1);

    await processUnassignedBookings();
    expect(await Refund.countDocuments({ bookingId: booking._id })).toBe(1);
  });

  it("cancels when the barber is no longer at the salon", async () => {
    const booking = await todayBooking("11:45", "12:30");
    await BarberProfile.updateOne({ _id: A._id }, { currentBranchId: null });

    await processUnassignedBookings();

    expect((await reload(booking)).statusId.name).toBe("CANCELLED");
  });

  it("leaves bookings alone when the barber can serve them or a substitute was assigned", async () => {
    const fine = await todayBooking("11:45", "12:30");
    await unavailableToday(B);
    const covered = await todayBooking("12:00", "12:45", { barberId: B.userId });
    await substitute(covered, C);

    await processUnassignedBookings();

    expect((await reload(fine)).statusId.name).toBe("CONFIRMED");
    expect((await reload(covered)).statusId.name).toBe("CONFIRMED");
    expect(await Refund.countDocuments({})).toBe(0);
  });

  it("does not touch a booking that is more than 4 hours away", async () => {
    await unavailableToday(A);
    await todayBooking("16:00", "16:45");

    await processUnassignedBookings();

    expect(await noticesFor(ownerId, "SUBSTITUTE_NEEDED")).toHaveLength(0);
  });
});
