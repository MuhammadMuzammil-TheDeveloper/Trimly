import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Payment from "../../model/paymentModel.js";
import Refund from "../../model/refundModel.js";
import Notification from "../../model/notificationModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import BarberLeave from "../../model/barberLeaveModel.js";
import Service from "../../model/serviceModel.js";
import "../../model/userModel.js";

import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";
import { acceptBooking, rejectBooking } from "../../services/booking/bookingActionService.js";
import { cancelBooking } from "../../services/booking/cancelBookingService.js";
import { calculateRefund } from "../../services/booking/calculateRefundService.js";
import {
  fetchAvailableDates,
  fetchAvailableSlots,
} from "../../services/customer/bookingDetailsService.js";
import { takeBreak, endBreak } from "../../services/barber/barberBreakService.js";
import { setBreakReminder } from "../../services/customer/breakReminderService.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const MONDAY = "2030-06-10";
const TUESDAY = "2030-06-11";
// Karachi is UTC+5, so 15:00 UTC is 20:00 local.
const karachi = (date, time) => new Date(`${date}T${time}:00.000+05:00`);
const id = () => new mongoose.Types.ObjectId();

let barber;
let service;

const setNow = (date, time) => jest.setSystemTime(karachi(date, time));

beforeEach(async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.useFakeTimers({
    now: karachi(MONDAY, "20:00"),
    doNotFake: ["hrtime", "nextTick", "performance", "queueMicrotask", "setImmediate",
      "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout"],
  });

  await Status.insertMany([
    ...["PENDING_BARBER", "PENDING_BARBER_APPROVAL", "CONFIRMED", "REJECTED", "CANCELLED", "COMPLETED"]
      .map((name) => ({ name, type: "BOOKING" })),
    { name: "SUCCESS", type: "PAYMENT" },
    { name: "PENDING", type: "REFUND" },
  ]);
  await Booking.init(); // the unique slot index is part of the behaviour

  const branchId = id();
  await insertApprovedBranch(branchId);
  barber = await BarberProfile.create({ userId: id(), currentBranchId: branchId, isAvailable: true });
  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: barber._id,
      dayOfWeek,
      startTime: "09:00",
      endTime: "17:00",
      isWorkingDay: true,
    })),
  );
  service = await Service.create({
    branchId, categoryId: id(), name: "Haircut", price: 1000, durationMinutes: 30, isActive: true,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const book = (date, startTime, customerId = id()) =>
  requestBookingWithTimer(String(customerId), {
    barberProfileId: String(barber._id),
    serviceIds: [String(service._id)],
    date,
    startTime,
  });

const statusOf = async (bookingId) =>
  (await Booking.findById(bookingId).populate("statusId")).statusId.name;

describe("off-peak booking", () => {
  it("is paid at once and waits for the barber", async () => {
    const result = await book(TUESDAY, "11:00");

    expect(result.status).toBe("PENDING_BARBER_APPROVAL");
    expect(result.bookingFlow).toBe("OFF_PEAK");
    const payment = await Payment.findOne({ bookingId: result.bookingId });
    expect(payment.amount).toBe(300);
    expect(await Notification.countDocuments({ type: "OFF_PEAK_REQUEST" })).toBe(1);
  });

  it("only allows the next duty day", async () => {
    await expect(book("2030-06-12", "11:00")).rejects.toThrow("OFF_PEAK_DATE_NOT_ALLOWED");

    const dates = await fetchAvailableDates(String(barber._id), String(service._id), 7);
    expect(dates.bookingFlow).toBe("OFF_PEAK");
    expect(dates.availableDates).toEqual([TUESDAY]);
  });

  it("uses the timer flow for tomorrow while the barber is on duty", async () => {
    setNow(MONDAY, "11:00");

    expect((await book(TUESDAY, "11:00")).status).toBe("PENDING_BARBER");
  });

  it("needs more than an hour before the appointment", async () => {
    setNow(MONDAY, "08:30");

    await expect(book(MONDAY, "09:00")).rejects.toThrow("OFF_PEAK_TOO_SOON");
    const slots = await fetchAvailableSlots(String(barber._id), MONDAY, String(service._id));
    expect(slots.availableSlots.map((s) => s.startTime)).not.toContain("09:30");
  });

  it("does not queue a taken slot", async () => {
    await book(TUESDAY, "11:00");

    await expect(book(TUESDAY, "11:00")).rejects.toThrow("SLOT_NOT_AVAILABLE");
  });

  it("is confirmed by the normal accept button", async () => {
    const { bookingId } = await book(TUESDAY, "11:00");

    await acceptBooking(barber.userId, bookingId);

    expect(await statusOf(bookingId)).toBe("CONFIRMED");
  });

  it("frees the slot and records a refund when rejected", async () => {
    const { bookingId } = await book(TUESDAY, "11:00");

    await rejectBooking(barber.userId, bookingId, "Cannot come");

    expect(await statusOf(bookingId)).toBe("REJECTED");
    expect((await Refund.findOne({ bookingId })).amount).toBe(300);
    expect((await book(TUESDAY, "11:00")).status).toBe("PENDING_BARBER_APPROVAL");
  });

  it("gives no refund when the customer cancels", async () => {
    const customerId = id();
    const { bookingId } = await book(TUESDAY, "11:00", customerId);

    const estimate = await calculateRefund(String(customerId), String(bookingId));
    expect(estimate.cancellationEligible).toBe(true);
    expect(estimate.estimatedRefundAmount).toBe(0);

    await cancelBooking(String(customerId), String(bookingId), { reason: "Plans changed" });
    expect(await statusOf(bookingId)).toBe("CANCELLED");
    expect(await Refund.countDocuments({})).toBe(0);
  });
});

describe("temporary leave", () => {
  const leave = (startTime, endTime, date = MONDAY) =>
    BarberLeave.create({
      barberProfileId: barber._id,
      leaveDate: new Date(`${date}T00:00:00.000Z`),
      startTime,
      endTime,
      reason: "Errand",
    });

  it("removes the slots inside the leave and refuses booking them", async () => {
    setNow(MONDAY, "10:00");
    await leave("14:00", "15:00");

    const slots = await fetchAvailableSlots(String(barber._id), MONDAY, String(service._id));
    const times = slots.availableSlots.map((s) => s.startTime);
    expect(times).not.toContain("14:00");
    expect(times).toContain("15:00");
    await expect(book(MONDAY, "14:30")).rejects.toThrow("BARBER_ON_LEAVE");
  });

  it("switches to off-peak while the barber is on leave", async () => {
    setNow(MONDAY, "10:00");
    await leave("09:00", "12:00");

    const result = await book(MONDAY, "13:00");

    expect(result.status).toBe("PENDING_BARBER_APPROVAL");
  });
});

describe("while the barber is on a break", () => {
  beforeEach(async () => {
    setNow(MONDAY, "10:00");
    await takeBreak(barber.userId, { durationMinutes: 30, reason: "Prayer" });
  });

  it("refuses every booking and says when to come back", async () => {
    const error = await book(MONDAY, "15:00").catch((e) => e);

    expect(error.message).toBe("BARBER_ON_BREAK_NOW");
    expect(error.details).toEqual({ endTime: "10:30" });
  });

  it("notifies a waiting customer when the break is ended early", async () => {
    const customerId = id();
    await setBreakReminder(customerId, String(barber._id));
    expect((await setBreakReminder(customerId, String(barber._id))).alreadySet).toBe(true);

    setNow(MONDAY, "10:10");
    await endBreak(barber.userId);

    const reminder = await Notification.findOne({ userId: customerId, type: "BREAK_OVER" });
    expect(reminder.status).toBe("SENT");
  });
});
