// Barber 1-hour reminder and notifications to the salon owner (phase 15).
import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import Notification from "../../model/notificationModel.js";
import Service from "../../model/serviceModel.js";
import User from "../../model/userModel.js";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";
import { acceptBooking, rejectBooking, payDeposit } from "../../services/booking/bookingActionService.js";
import { cancelBooking } from "../../services/booking/cancelBookingService.js";
import { markNoShow } from "../../services/barber/barberOperationService.js";
import { substituteBarberBooking } from "../../services/owner/ownerSubstituteService.js";
import { notifyOwnerOffPeakDeclined } from "../../services/notification/notificationService.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const id = () => new mongoose.Types.ObjectId();
const today = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const tomorrow = () => new Date(Date.now() + 29 * 3600 * 1000).toISOString().slice(0, 10);
const later = (minutes) => jest.setSystemTime(Date.now() + minutes * 60 * 1000);

let ownerId;
let branchId;
let barberA;
let barberB;
let service;

const addUser = async (roles) => {
  const _id = id();
  await User.collection.insertOne({
    _id, name: "Person", email: `${_id}@t.local`, phone: String(_id).slice(-11), roles, deletedAt: null,
  });
  return _id;
};

const addBarber = async () => {
  const userId = await addUser(["BARBER"]);
  const profile = await BarberProfile.create({ userId, currentBranchId: branchId, isAvailable: true });
  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({ barberProfileId: profile._id, dayOfWeek, startTime: "09:00", endTime: "18:00", isWorkingDay: true })),
  );
  return profile;
};

const book = (customer, over = {}) =>
  requestBookingWithTimer(String(customer), {
    barberProfileId: String(barberA._id), serviceIds: [String(service._id)], date: today(), startTime: "14:00", ...over,
  });

const paid = async (customer, over = {}) => {
  const { bookingId } = await book(customer, over);
  await acceptBooking(barberA.userId, bookingId);
  await payDeposit(String(customer), bookingId);
  return bookingId;
};

const notices = (userId, type) => Notification.find({ userId, type }).lean();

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
  await Notification.init();
  ownerId = await addUser(["SALON_OWNER"]);
  branchId = id();
  await insertApprovedBranch(branchId, { ownerId });
  barberA = await addBarber();
  barberB = await addBarber();
  service = await Service.create({ branchId, categoryId: id(), name: "Haircut", price: 1000, durationMinutes: 30, isActive: true });
});

describe("1-hour reminder for the barber", () => {
  it("is scheduled for the customer and the barber, one hour before", async () => {
    const customer = await addUser(["CUSTOMER"]);
    const bookingId = await paid(customer);

    const reminders = await Notification.find({ bookingId, type: "APPOINTMENT_REMINDER_1H" }).lean();

    expect(reminders).toHaveLength(2);
    expect(reminders.every((r) => r.status === "SCHEDULED")).toBe(true);
    const forBarber = reminders.find((r) => String(r.userId) === String(barberA.userId));
    const forCustomer = reminders.find((r) => String(r.userId) === String(customer));
    expect(forBarber.message).toBe("You have an appointment scheduled for 14:00.");
    expect(forCustomer.message).toMatch(/Please arrive on time/);
    // 14:00 Karachi is 09:00 UTC; the reminder is at 13:00 Karachi.
    expect(new Date(forBarber.scheduledAt).toISOString().slice(11, 16)).toBe("08:00");
    expect(forBarber.message).not.toMatch(/Person/);
  });

  it("moves to the new barber when the owner gives the booking to a substitute", async () => {
    const customer = await addUser(["CUSTOMER"]);
    const bookingId = await paid(customer);

    await substituteBarberBooking(String(ownerId), String(branchId), {
      bookingId: String(bookingId), substituteBarberProfileId: String(barberB._id), reason: "The barber is ill",
    });

    const reminder = (userId) => Notification.findOne({ bookingId, userId, type: "APPOINTMENT_REMINDER_1H" }).lean();
    expect((await reminder(barberA.userId)).status).toBe("CANCELLED");
    expect((await reminder(barberB.userId)).status).toBe("SCHEDULED");
    expect((await reminder(customer)).status).toBe("SCHEDULED");
  });

  it("is cancelled for both when the customer cancels", async () => {
    const customer = await addUser(["CUSTOMER"]);
    const bookingId = await paid(customer);

    await cancelBooking(String(customer), String(bookingId), { reason: "Plans changed" });

    const reminders = await Notification.find({ bookingId, type: "APPOINTMENT_REMINDER_1H" }).lean();
    expect(reminders.map((r) => r.status)).toEqual(["CANCELLED", "CANCELLED"]);
  });
});

describe("owner notifications", () => {
  it("tells the owner when a customer cancels, with the late flag", async () => {
    const customer = await addUser(["CUSTOMER"]);
    const bookingId = await paid(customer);
    later(200); // 13:20 Karachi, 40 minutes before the appointment

    await cancelBooking(String(customer), String(bookingId), { reason: "Plans changed" });

    const [note] = await notices(ownerId, "OWNER_BOOKING_CANCELLED");
    expect(note).toMatchObject({ status: "SENT", title: "Booking cancelled by the customer" });
    expect(note.data).toMatchObject({
      bookingId: String(bookingId), branchId: String(branchId), barberId: String(barberA.userId), isLateCancel: true,
    });
    expect(note.message).toMatch(/late cancellation/);
    // No customer name, price or code in what the owner is sent.
    expect(JSON.stringify(note)).not.toMatch(/Person|TRM-|depositAmount|1000/);
  });

  it("tells the owner about a no-show, once", async () => {
    const customer = await addUser(["CUSTOMER"]);
    const bookingId = await paid(customer);
    later(5 * 60);

    await markNoShow(barberA.userId, bookingId);

    const found = await notices(ownerId, "OWNER_BOOKING_NO_SHOW");
    expect(found).toHaveLength(1);
    expect(found[0].data).toMatchObject({ branchId: String(branchId), bookingId: String(bookingId) });
  });

  it("tells the owner when a barber declines or does not answer an off-peak booking", async () => {
    const customer = await addUser(["CUSTOMER"]);
    jest.setSystemTime(new Date(`${today()}T15:00:00.000Z`)); // 20:00 in Karachi: the barber is off duty
    const { bookingId } = await book(customer, { date: tomorrow(), startTime: "11:00" });

    await rejectBooking(barberA.userId, bookingId, "Cannot come");

    const [declined] = await notices(ownerId, "OWNER_OFF_PEAK_DECLINED");
    expect(declined).toBeTruthy();
    expect(declined.data.byTimeout).toBe(false);

    const booking = await Booking.findById(bookingId).lean();
    await notifyOwnerOffPeakDeclined({ ...booking, _id: id() }, { byTimeout: true });
    const timedOut = (await Notification.find({ userId: ownerId, type: "OWNER_OFF_PEAK_DECLINED" }).lean()).find((n) => n.data.byTimeout);
    expect(timedOut.title).toMatch(/no answer from the barber/);
  });

  it("does not fail the booking action when the salon has no owner", async () => {
    await mongoose.connection.collection("branches").updateOne({ _id: branchId }, { $set: { ownerId: null } });
    const customer = await addUser(["CUSTOMER"]);
    const bookingId = await paid(customer);

    await expect(cancelBooking(String(customer), String(bookingId), { reason: "Plans changed" })).resolves.toBeTruthy();
    expect(await Notification.countDocuments({ type: "OWNER_BOOKING_CANCELLED" })).toBe(0);
  });
});
