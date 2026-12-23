import { describe, it, expect, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import "../onDutyClock.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Payment from "../../model/paymentModel.js";
import Refund from "../../model/refundModel.js";
import Notification from "../../model/notificationModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import BarberBreak from "../../model/barberBreakModel.js";
import BarberLeave from "../../model/barberLeaveModel.js";
import Service from "../../model/serviceModel.js";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";

import {
  barberRescheduleRequest,
  customerRespondToReschedule,
  expireReschedules,
} from "../../services/booking/barberRescheduleService.js";
import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";
import { fetchAvailableSlots } from "../../services/customer/bookingDetailsService.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const id = () => new mongoose.Types.ObjectId();

// The suite clock is fixed to 10:00 (Asia/Karachi) today.
const today = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
const plusDays = (n) =>
  new Date(new Date(`${today}T00:00:00.000Z`).getTime() + n * 86400000)
    .toISOString()
    .slice(0, 10);
const D1 = plusDays(3);
const D2 = plusDays(5);
const dayName = (date) => DAYS[new Date(`${date}T00:00:00.000Z`).getUTCDay()];

let barber;
let customerId;
let branchId;
let status;
let service;

const seed = async () => {
  const docs = await Status.insertMany([
    ...[
      "PENDING_BARBER",
      "PENDING_CUSTOMER",
      "CONFIRMED",
      "PENDING_CUSTOMER_RESCHEDULE",
      "CANCELLED",
      "EXPIRED",
      "IN_PROGRESS",
    ].map((name) => ({ name, type: "BOOKING" })),
    { name: "PENDING", type: "REFUND" },
    { name: "SUCCESS", type: "PAYMENT" },
  ]);
  status = Object.fromEntries(docs.filter((s) => s.type === "BOOKING").map((s) => [s.name, s]));

  branchId = id();
  await insertApprovedBranch(branchId);
  customerId = id();
  barber = await BarberProfile.create({
    userId: id(),
    currentBranchId: branchId,
    isAvailable: true,
  });
  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: barber._id,
      dayOfWeek,
      startTime: "09:00",
      endTime: "18:00",
      isWorkingDay: true,
    })),
  );
  service = await Service.create({
    branchId,
    categoryId: id(),
    name: "Haircut",
    price: 800,
    durationMinutes: 30,
    isActive: true,
  });
};

let codes = 0;
// A confirmed 30 min service: 10:00 to 10:45 including the 15 min buffer.
const makeBooking = (over = {}) =>
  Booking.create({
    appointmentCode: `TRM-R${++codes}`,
    customerId,
    barberId: barber.userId,
    branchId,
    statusId: status.CONFIRMED._id,
    bookingDate: new Date(`${D1}T00:00:00.000Z`),
    startTime: "10:00",
    endTime: "10:45",
    services: [{ serviceId: service._id, name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 1000,
    depositAmount: 300,
    ...over,
  });

const propose = (booking, proposal, barberUserId = barber.userId) =>
  barberRescheduleRequest(barberUserId, String(booking._id), proposal);
const answer = (booking, action, user = customerId) =>
  customerRespondToReschedule(user, String(booking._id), action);
const reload = (booking) => Booking.findById(booking._id).populate("statusId");

describe("barber reschedule", () => {
  beforeEach(seed);

  describe("proposing a new time", () => {
    it("accepts a time on another date and calculates the end time", async () => {
      const booking = await makeBooking();

      const result = await propose(booking, { newDate: D2, newStartTime: "14:00" });

      expect(result.status).toBe("PENDING_CUSTOMER_RESCHEDULE");
      expect(result.proposed).toEqual({ date: D2, startTime: "14:00", endTime: "14:45" });

      const saved = await reload(booking);
      expect(saved.statusId.name).toBe("PENDING_CUSTOMER_RESCHEDULE");
      // Nothing changes until the customer agrees.
      expect(saved.startTime).toBe("10:00");
      expect(saved.bookingDate.toISOString().slice(0, 10)).toBe(D1);
      const minutes = (saved.holdExpiresAt.getTime() - Date.now()) / 60000;
      expect(minutes).toBeGreaterThan(4.5);
      expect(minutes).toBeLessThanOrEqual(5);
    });

    it("keeps the barber's reason and shows it to the customer", async () => {
      const booking = await makeBooking();

      const result = await propose(booking, {
        newDate: D2,
        newStartTime: "14:00",
        reason: "Barber has a family emergency",
      });

      expect(result.reason).toBe("Barber has a family emergency");
      expect((await Booking.findById(booking._id)).rescheduleReason).toBe(
        "Barber has a family emergency",
      );
      const note = await Notification.findOne({
        userId: customerId,
        type: "RESCHEDULE_REQUESTED",
      });
      expect(note.message).toMatch(/Reason: Barber has a family emergency\./);
      expect(note.data.reason).toBe("Barber has a family emergency");

      // The reason is cleared with the proposal once the customer answers.
      await answer(booking, "ACCEPT");
      expect((await Booking.findById(booking._id)).rescheduleReason).toBeNull();
    });

    it("keeps the same day when no date is given", async () => {
      const booking = await makeBooking();
      const result = await propose(booking, { newStartTime: "15:00" });
      expect(result.proposed.date).toBe(D1);
    });

    it("tells the customer", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });

      const note = await Notification.findOne({ userId: customerId, type: "RESCHEDULE_REQUESTED" });
      expect(note).not.toBeNull();
      expect(note.data.proposed).toMatchObject({ date: D2, startTime: "14:00" });
    });

    it("only works on a confirmed booking of that barber", async () => {
      const waiting = await makeBooking({ statusId: status.PENDING_BARBER._id });
      await expect(propose(waiting, { newStartTime: "15:00" })).rejects.toThrow("INVALID_STATE");

      const booking = await makeBooking({ startTime: "11:00", endTime: "11:45" });
      await expect(propose(booking, { newStartTime: "15:00" }, id())).rejects.toThrow(
        "BOOKING_NOT_FOUND",
      );
    });

    it("is refused within one hour of the appointment", async () => {
      const booking = await makeBooking({
        bookingDate: new Date(`${today}T00:00:00.000Z`),
        startTime: "10:30",
        endTime: "11:15",
      });
      await expect(propose(booking, { newStartTime: "16:00" })).rejects.toThrow(
        "TOO_LATE_TO_RESCHEDULE",
      );
    });

    it("needs the new time to be at least one hour away and different", async () => {
      const booking = await makeBooking({
        bookingDate: new Date(`${today}T00:00:00.000Z`),
        startTime: "14:00",
        endTime: "14:45",
      });
      await expect(propose(booking, { newStartTime: "10:30" })).rejects.toThrow("NEW_TIME_TOO_SOON");
      await expect(propose(booking, { newStartTime: "14:00" })).rejects.toThrow(
        "NEW_TIME_SAME_AS_CURRENT",
      );
    });

    it("rejects a bad date", async () => {
      const booking = await makeBooking();
      await expect(propose(booking, { newDate: "2030-02-31", newStartTime: "14:00" })).rejects.toThrow(
        "INVALID_DATE",
      );
    });

    it("checks working day and working hours", async () => {
      const booking = await makeBooking();
      await expect(propose(booking, { newStartTime: "07:00" })).rejects.toThrow("OUTSIDE_WORKING_HOURS");
      await expect(propose(booking, { newStartTime: "19:00" })).rejects.toThrow("OUTSIDE_WORKING_HOURS");

      await BarberSchedule.updateOne(
        { barberProfileId: barber._id, dayOfWeek: dayName(D2) },
        { isWorkingDay: false },
      );
      await expect(propose(booking, { newDate: D2, newStartTime: "14:00" })).rejects.toThrow(
        "BARBER_NOT_WORKING_THIS_DAY",
      );
    });

    it("checks one-off breaks and leave", async () => {
      const booking = await makeBooking();

      await BarberBreak.create({
        barberProfileId: barber._id,
        breakDate: new Date(`${D1}T00:00:00.000Z`),
        startTime: "15:00",
        endTime: "15:30",
        durationMinutes: 30,
        reason: "Lunch",
      });
      await expect(propose(booking, { newStartTime: "15:10" })).rejects.toThrow("BARBER_ON_BREAK");

      await BarberLeave.create({
        barberProfileId: barber._id,
        leaveDate: new Date(`${D1}T00:00:00.000Z`),
        startTime: "16:00",
        endTime: "17:00",
        reason: "Appointment",
      });
      await expect(propose(booking, { newStartTime: "16:15" })).rejects.toThrow("BARBER_ON_LEAVE");
    });

    it("refuses days the barber is unavailable", async () => {
      const booking = await makeBooking();
      await BarberProfile.updateOne(
        { _id: barber._id },
        {
          unavailableFrom: new Date(`${D2}T00:00:00.000Z`),
          unavailableTo: new Date(`${plusDays(6)}T00:00:00.000Z`),
        },
      );
      await expect(propose(booking, { newDate: D2, newStartTime: "14:00" })).rejects.toThrow(
        "BARBER_UNAVAILABLE_ON_DATE",
      );
    });

    it("is refused when another booking is in the way", async () => {
      const booking = await makeBooking();
      await makeBooking({
        customerId: id(),
        bookingDate: new Date(`${D2}T00:00:00.000Z`),
        startTime: "14:15",
        endTime: "15:00",
      });
      await expect(propose(booking, { newDate: D2, newStartTime: "14:00" })).rejects.toThrow(
        "NEW_SLOT_NOT_AVAILABLE",
      );
    });

    it("can be sent again after the customer did not answer", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await Booking.updateOne({ _id: booking._id }, { holdExpiresAt: new Date(Date.now() - 1000) });
      await expireReschedules();

      await propose(booking, { newDate: D2, newStartTime: "15:00" });
      expect(
        await Notification.countDocuments({ userId: customerId, type: "RESCHEDULE_REQUESTED" }),
      ).toBe(1);
      expect((await reload(booking)).rescheduleProposedStartTime).toBe("15:00");
    });
  });

  describe("the proposed time is held", () => {
    it("blocks a new booking request for that time", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });

      await expect(
        requestBookingWithTimer(id(), {
          barberProfileId: String(barber._id),
          serviceIds: [String(service._id)],
          date: D2,
          startTime: "14:00",
        }),
      ).rejects.toThrow("SLOT_NOT_AVAILABLE");
    });

    it("hides the time from the available slots until it is answered", async () => {
      const booking = await makeBooking();
      const isFree = async () => {
        const day = await fetchAvailableSlots(String(barber._id), D2, String(service._id));
        const slot = day.availableSlots.find((s) => s.startTime === "14:00");
        return Boolean(slot) && slot.isAvailable !== false;
      };
      expect(await isFree()).toBe(true);

      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      expect(await isFree()).toBe(false);
    });

    it("keeps the old time blocked too", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });

      await expect(
        requestBookingWithTimer(id(), {
          barberProfileId: String(barber._id),
          serviceIds: [String(service._id)],
          date: D1,
          startTime: "10:00",
        }),
      ).rejects.toThrow("SLOT_NOT_AVAILABLE");
    });
  });

  describe("customer accepts", () => {
    it("moves the paid appointment to the new date and time", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });

      const result = await answer(booking, "ACCEPT");

      expect(result.status).toBe("CONFIRMED");
      const saved = await reload(booking);
      expect(saved.statusId.name).toBe("CONFIRMED");
      expect(saved.bookingDate.toISOString().slice(0, 10)).toBe(D2);
      expect(saved.startTime).toBe("14:00");
      expect(saved.endTime).toBe("14:45");
      expect(saved.holdExpiresAt).toBeNull();
      expect(saved.rescheduleProposedDate).toBeNull();
      expect(saved.rescheduleProposedStartTime).toBeNull();
      expect(saved.rescheduleProposedEndTime).toBeNull();
      expect(saved.isActive).toBe(true);
      // No second payment is asked for.
      expect(await Payment.countDocuments({})).toBe(0);

      expect(await Notification.countDocuments({ userId: barber.userId, type: "RESCHEDULE_ACCEPTED" })).toBe(1);
    });

    it("frees the old time", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await answer(booking, "ACCEPT");

      const result = await requestBookingWithTimer(id(), {
        barberProfileId: String(barber._id),
        serviceIds: [String(service._id)],
        date: D1,
        startTime: "10:00",
      });
      expect(result.status).toBe("PENDING_BARBER");
    });

    it("cannot be answered twice", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await answer(booking, "ACCEPT");
      await expect(answer(booking, "ACCEPT")).rejects.toThrow("INVALID_STATE");
    });

    it("keeps the old time when the new one was taken meanwhile", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      // Something got into the slot after the proposal (for example a break).
      await BarberBreak.create({
        barberProfileId: barber._id,
        breakDate: new Date(`${D2}T00:00:00.000Z`),
        startTime: "14:00",
        endTime: "14:30",
        durationMinutes: 30,
        reason: "Prayer",
      });

      await expect(answer(booking, "ACCEPT")).rejects.toThrow("RESCHEDULE_SLOT_UNAVAILABLE");

      const saved = await reload(booking);
      expect(saved.statusId.name).toBe("CONFIRMED");
      expect(saved.startTime).toBe("10:00");
      expect(saved.bookingDate.toISOString().slice(0, 10)).toBe(D1);
      expect(saved.rescheduleProposedDate).toBeNull();
      expect(await Notification.countDocuments({ type: "RESCHEDULE_FAILED" })).toBe(2);
    });
  });

  describe("customer rejects", () => {
    it("cancels the appointment and refunds the whole deposit", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });

      const result = await answer(booking, "REJECT");

      expect(result.status).toBe("CANCELLED");
      const saved = await reload(booking);
      expect(saved.statusId.name).toBe("CANCELLED");
      expect(saved.isActive).toBe(false);
      expect(saved.holdExpiresAt).toBeNull();
      expect(saved.rescheduleProposedDate).toBeNull();

      const refund = await Refund.findOne({ bookingId: booking._id });
      expect(refund.amount).toBe(300);
      expect(refund.reason).toContain("rejected reschedule");
      expect(await Notification.countDocuments({ userId: barber.userId, type: "RESCHEDULE_REJECTED" })).toBe(1);
    });

    it("refunds an off-peak booking against its existing payment", async () => {
      const booking = await makeBooking({ isOffPeakBooking: true });
      const payment = await Payment.create({
        bookingId: booking._id,
        statusId: (await Status.findOne({ type: "PAYMENT" }))._id,
        paymentGateway: "JAZZCASH",
        transactionId: "MOCK-1",
        amount: 300,
      });
      await propose(booking, { newDate: D2, newStartTime: "14:00" });

      await answer(booking, "REJECT");

      expect(await Payment.countDocuments({})).toBe(1);
      expect((await Refund.findOne({ bookingId: booking._id })).paymentId).toEqual(payment._id);
    });

    it("records the missing payment of a timer booking so the refund has one", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await answer(booking, "REJECT");

      const payment = await Payment.findOne({ bookingId: booking._id });
      expect(payment.amount).toBe(300);
      expect((await Refund.findOne({ bookingId: booking._id })).paymentId).toEqual(payment._id);
    });

    it("frees both times", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await answer(booking, "REJECT");

      const old = await requestBookingWithTimer(id(), {
        barberProfileId: String(barber._id),
        serviceIds: [String(service._id)],
        date: D1,
        startTime: "10:00",
      });
      expect(old.status).toBe("PENDING_BARBER");
    });
  });

  describe("off-peak bookings", () => {
    // 10:00 three days ahead; "now" is 10:00 today.
    const startsAtUtc = (date, time) => new Date(`${date}T${time}:00.000+05:00`);

    it("give the customer until 1 hour before the current appointment", async () => {
      const booking = await makeBooking({ isOffPeakBooking: true });

      const result = await propose(booking, { newDate: D2, newStartTime: "14:00" });

      expect(result.holdExpiresAt.getTime()).toBe(startsAtUtc(D1, "09:00").getTime());
      const note = await Notification.findOne({ userId: customerId, type: "RESCHEDULE_REQUESTED" });
      expect(note.message).toContain("Please answer before");
      expect(note.message).not.toContain("within 5 minutes");
    });

    it("can be accepted hours later, before that deadline", async () => {
      const booking = await makeBooking({ isOffPeakBooking: true });
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      // Two days pass without an answer; the deadline is still ahead.
      const deadline = (await reload(booking)).holdExpiresAt;
      expect(deadline.getTime() - Date.now()).toBeGreaterThan(2 * 86400000);

      await answer(booking, "ACCEPT");

      const saved = await reload(booking);
      expect(saved.statusId.name).toBe("CONFIRMED");
      expect(saved.startTime).toBe("14:00");
      expect(saved.bookingDate.toISOString().slice(0, 10)).toBe(D2);
    });

    it("rejecting cancels the booking and refunds the deposit", async () => {
      const booking = await makeBooking({ isOffPeakBooking: true });
      await Payment.create({
        bookingId: booking._id,
        statusId: (await Status.findOne({ type: "PAYMENT" }))._id,
        paymentGateway: "JAZZCASH",
        transactionId: "MOCK-OP",
        amount: 300,
      });
      await propose(booking, { newDate: D2, newStartTime: "14:00" });

      await answer(booking, "REJECT");

      expect((await reload(booking)).statusId.name).toBe("CANCELLED");
      expect((await Refund.findOne({ bookingId: booking._id })).amount).toBe(300);
    });

    it("stay as they are when the customer has not answered by the deadline", async () => {
      const booking = await makeBooking({ isOffPeakBooking: true });
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await Booking.updateOne({ _id: booking._id }, { holdExpiresAt: new Date(Date.now() - 1000) });

      await expireReschedules();

      const saved = await reload(booking);
      expect(saved.statusId.name).toBe("CONFIRMED");
      expect(saved.startTime).toBe("10:00");
      expect(await Refund.countDocuments({})).toBe(0);
      await expect(answer(booking, "ACCEPT")).rejects.toThrow("INVALID_STATE");
    });

    it("need at least 65 minutes before the start so the customer has time to answer", async () => {
      const today10 = new Date(`${today}T00:00:00.000Z`);
      const tooClose = await makeBooking({
        isOffPeakBooking: true,
        bookingDate: today10,
        startTime: "11:03",
        endTime: "11:48",
      });
      await expect(propose(tooClose, { newStartTime: "16:00" })).rejects.toMatchObject({
        message: "TOO_LATE_TO_RESCHEDULE",
        details: { cutoffMinutes: 65, isOffPeakBooking: true },
      });

      // The same time is fine for a working-hours booking (only 60 minutes needed; here 64 minutes away).
      const regular = await makeBooking({
        bookingDate: today10,
        startTime: "11:04",
        endTime: "11:49",
        customerId: id(),
      });
      const result = await propose(regular, { newStartTime: "16:00" });
      expect(result.status).toBe("PENDING_CUSTOMER_RESCHEDULE");
    });
  });

  describe("no answer", () => {
    it("leaves the appointment as it was and tells both sides", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await Booking.updateOne({ _id: booking._id }, { holdExpiresAt: new Date(Date.now() - 1000) });

      await expireReschedules();

      const saved = await reload(booking);
      expect(saved.statusId.name).toBe("CONFIRMED");
      expect(saved.startTime).toBe("10:00");
      expect(saved.bookingDate.toISOString().slice(0, 10)).toBe(D1);
      expect(saved.holdExpiresAt).toBeNull();
      expect(saved.rescheduleProposedDate).toBeNull();
      expect(await Refund.countDocuments({})).toBe(0);
      expect(await Notification.countDocuments({ type: "RESCHEDULE_EXPIRED" })).toBe(2);
    });

    it("does not touch a request that is still waiting", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await expireReschedules();
      expect((await reload(booking)).statusId.name).toBe("PENDING_CUSTOMER_RESCHEDULE");
    });

    it("answering late is refused and the appointment stays", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await Booking.updateOne({ _id: booking._id }, { holdExpiresAt: new Date(Date.now() - 1000) });

      await expect(answer(booking, "ACCEPT")).rejects.toThrow("RESCHEDULE_REQUEST_EXPIRED");

      const saved = await reload(booking);
      expect(saved.statusId.name).toBe("CONFIRMED");
      expect(saved.startTime).toBe("10:00");
    });

    it("only the booking's customer can answer", async () => {
      const booking = await makeBooking();
      await propose(booking, { newDate: D2, newStartTime: "14:00" });
      await expect(answer(booking, "ACCEPT", id())).rejects.toThrow("BOOKING_NOT_FOUND");
    });
  });
});
