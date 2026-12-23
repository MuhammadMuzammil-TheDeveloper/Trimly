import { describe, it, expect, beforeEach, jest } from "@jest/globals";
import { insertApprovedBranch } from "../helpers/approvedBranch.js";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import BookingQueue from "../../model/bookingQueueModel.js";
import Status from "../../model/statusModel.js";
import Notification from "../../model/notificationModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import BarberBreak from "../../model/barberBreakModel.js";
import Service from "../../model/serviceModel.js";
import "../../model/userModel.js";
import "../../model/branchModel.js";
import "../onDutyClock.js";

import { requestBookingWithTimer } from "../../services/booking/requestBookingService.js";
import {
  acceptBooking,
  rejectBooking,
  payDeposit,
} from "../../services/booking/bookingActionService.js";
import { runQueueCycle } from "../../services/booking/queuePromotionService.js";
import {
  getMyQueueEntry,
  leaveQueue,
} from "../../services/booking/queueService.js";
import { startService, completeService } from "../../services/barber/barberOperationService.js";
import { fetchAvailableSlots } from "../../services/customer/bookingDetailsService.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const id = () => new mongoose.Types.ObjectId();
// onDutyClock pins 10:00 Karachi today; slots later today are used.
const today = () => new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
const later = (minutes) => jest.setSystemTime(Date.now() + minutes * 60 * 1000);

let barber;
let service;

beforeEach(async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  await Status.insertMany([
    ...["PENDING_BARBER", "PENDING_CUSTOMER", "PENDING_BARBER_APPROVAL", "PENDING_CUSTOMER_RESCHEDULE",
      "CONFIRMED", "IN_PROGRESS", "REJECTED", "CANCELLED", "COMPLETED", "EXPIRED"]
      .map((name) => ({ name, type: "BOOKING" })),
    ...["WAITING", "PROMOTED", "EXPIRED"].map((name) => ({ name, type: "QUEUE" })),
    { name: "SUCCESS", type: "PAYMENT" },
  ]);
  await Booking.init();

  const branchId = id();
  await insertApprovedBranch(branchId);
  barber = await BarberProfile.create({ userId: id(), currentBranchId: branchId, isAvailable: true });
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
    branchId, categoryId: id(), name: "Haircut", price: 1000, durationMinutes: 30, isActive: true,
  });
});

const book = (customer, startTime) =>
  requestBookingWithTimer(String(customer), {
    barberProfileId: String(barber._id),
    serviceIds: [String(service._id)],
    date: today(),
    startTime,
  });

const bookingOf = (customer) =>
  Booking.findOne({ customerId: customer }).populate("statusId", "name");
const entryOf = (customer) =>
  BookingQueue.findOne({ customerId: customer }).populate("statusId", "name");
const noticesFor = async (userId) =>
  (await Notification.find({ userId })).map((n) => n.type).sort();

describe("joining the queue", () => {
  it("queues for a request in progress, including an overlapping time", async () => {
    await book(id(), "14:00");

    const same = await book(id(), "14:00");
    const overlapping = await book(id(), "14:30");

    expect(same).toMatchObject({ queued: true, position: 1 });
    expect(overlapping).toMatchObject({ queued: true, position: 2 });
  });

  it("lists the slot as in progress", async () => {
    await book(id(), "14:00");

    const { availableSlots } = await fetchAvailableSlots(
      String(barber._id), today(), String(service._id),
    );

    expect(availableSlots.find((s) => s.startTime === "14:00")).toMatchObject({
      isAvailable: false,
      unavailableReason: "SLOT_IN_PROGRESS",
      canJoinQueue: true,
    });
  });

  it("refuses a confirmed slot and a time that has passed", async () => {
    const first = id();
    const { bookingId } = await book(first, "14:00");
    await acceptBooking(barber.userId, bookingId);
    await payDeposit(first, bookingId);

    await expect(book(id(), "14:00")).rejects.toThrow("SLOT_NOT_AVAILABLE");
    await expect(book(id(), "09:00")).rejects.toThrow("START_TIME_PASSED");
  });
});

describe("one booking per customer", () => {
  it("refuses a second booking or queue entry until the first ends", async () => {
    const customer = id();
    await book(customer, "14:00");
    await expect(book(customer, "14:00")).rejects.toThrow("CUSTOMER_HAS_ACTIVE_BOOKING");
    await expect(book(customer, "16:00")).rejects.toThrow("CUSTOMER_HAS_ACTIVE_BOOKING");

    const waiting = id();
    await book(waiting, "14:00");
    await expect(book(waiting, "16:00")).rejects.toThrow("CUSTOMER_HAS_ACTIVE_BOOKING");
  });

  it("lifts the block two hours after an uncompleted appointment", async () => {
    const customer = id();
    const { bookingId } = await book(customer, "11:00");
    await acceptBooking(barber.userId, bookingId);
    await payDeposit(customer, bookingId);

    later(3 * 60); // 13:00, the service ended at 11:30
    await expect(book(customer, "16:00")).rejects.toThrow("CUSTOMER_HAS_ACTIVE_BOOKING");

    later(31);
    await expect(book(customer, "16:00")).resolves.toMatchObject({ status: "PENDING_BARBER" });
  });

  it("lets only one of two simultaneous requests through", async () => {
    const customer = id();

    const results = await Promise.allSettled([book(customer, "14:00"), book(customer, "16:00")]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});

describe("keeping the customer's selection", () => {
  const selection = () => ({
    salonId: String(barber.currentBranchId),
    barberId: String(barber._id),
    date: today(),
    serviceIds: [String(service._id)],
  });

  it("returns it when the customer leaves the queue", async () => {
    const second = id();
    await book(id(), "14:00");
    const { queueId } = await book(second, "14:00");

    expect((await getMyQueueEntry(second)).rebook).toEqual(selection());
    expect((await leaveQueue(String(queueId), String(second))).rebook).toEqual(selection());
  });

  it("sends it with a rejection and with a slot taken notice", async () => {
    const first = id();
    const second = id();
    const { bookingId } = await book(first, "14:00");
    await rejectBooking(barber.userId, bookingId, "Busy");

    const rejected = await Notification.findOne({ userId: first, type: "BOOKING_REJECTED" });
    expect(rejected.data.rebook).toEqual(selection());

    const next = await book(id(), "15:00");
    await book(second, "15:00");
    await acceptBooking(barber.userId, next.bookingId);
    await payDeposit(next.customerId, next.bookingId);

    const taken = await Notification.findOne({ userId: second, type: "QUEUE_SLOT_TAKEN" });
    expect(taken.data.rebook).toEqual(selection());
  });
});

describe("one service at a time", () => {
  it("does not start the next service until the current one is completed", async () => {
    const confirm = async (time) => {
      const customer = id();
      const { bookingId } = await book(customer, time);
      await acceptBooking(barber.userId, bookingId);
      await payDeposit(customer, bookingId);
      return bookingId;
    };
    const first = await confirm("11:00");
    const second = await confirm("12:00");

    later(61); // the first appointment time (11:00) has arrived
    await startService(barber.userId, first, true);
    later(150); // the second appointment time has arrived
    await expect(startService(barber.userId, second, true)).rejects.toThrow(
      "ANOTHER_SERVICE_IN_PROGRESS",
    );

    await completeService(barber.userId, first, { customerPaid: true });
    await expect(startService(barber.userId, second, true)).resolves.toMatchObject({
      status: "IN_PROGRESS",
    });
  });
});

describe("moving the queue", () => {
  it("sends the next customer to the barber as soon as the first is rejected", async () => {
    const first = id();
    const second = id();
    const third = id();
    const { bookingId } = await book(first, "14:00");
    await book(second, "14:00");
    await book(third, "14:00");

    await rejectBooking(barber.userId, bookingId, "Busy");

    expect((await bookingOf(second)).statusId.name).toBe("PENDING_BARBER");
    expect((await entryOf(second)).statusId.name).toBe("PROMOTED");
    expect((await entryOf(third)).statusId.name).toBe("WAITING");
    expect((await getMyQueueEntry(third)).position).toBe(1);
    expect(await noticesFor(first)).toEqual(["BOOKING_REJECTED"]);
    expect(await noticesFor(second)).toEqual(["QUEUE_PROMOTED"]);
    // One for the first request and one for the customer moved up the queue.
    expect(await noticesFor(barber.userId)).toEqual(["BOOKING_REQUEST", "BOOKING_REQUEST"]);
  });

  it("moves on when the barber does not answer in two minutes", async () => {
    const first = id();
    const second = id();
    await book(first, "14:00");
    await book(second, "14:00");

    later(3);
    await runQueueCycle();

    expect((await bookingOf(first)).statusId.name).toBe("EXPIRED");
    expect((await bookingOf(second)).statusId.name).toBe("PENDING_BARBER");
    expect(await noticesFor(first)).toEqual(["BOOKING_TIMEOUT"]);
  });

  it("does not promote a waiting customer into a salon that is no longer approved", async () => {
    const first = id();
    const second = id();
    await book(first, "14:00");
    await book(second, "14:00");
    await mongoose.connection
      .collection("branches")
      .updateOne({ _id: barber.currentBranchId }, { $set: { approvalStatus: "PENDING" } });

    later(3);
    await runQueueCycle();

    expect(await bookingOf(second)).toBeNull();
    expect((await entryOf(second)).statusId.name).toBe("EXPIRED");
  });

  it("frees a timed-out slot for a new request without waiting for the cron", async () => {
    await book(id(), "14:00");
    later(3);

    await expect(book(id(), "14:00")).resolves.toMatchObject({ status: "PENDING_BARBER" });
  });

  it("tells the queue the slot is booked only once the deposit is paid", async () => {
    const first = id();
    const second = id();
    const { bookingId } = await book(first, "14:00");
    await book(second, "14:00");

    await acceptBooking(barber.userId, bookingId);
    await runQueueCycle();
    expect((await entryOf(second)).statusId.name).toBe("WAITING");

    await payDeposit(first, bookingId);
    expect((await BookingQueue.findOne({ customerId: second }).populate("statusId", "name")).statusId.name)
      .toBe("EXPIRED");
    expect(await noticesFor(second)).toEqual(["QUEUE_SLOT_TAKEN"]);
  });

  it("waits while the barber is on a break", async () => {
    const second = id();
    const { bookingId } = await book(id(), "14:00");
    await book(second, "14:00");
    await BarberBreak.create({
      barberProfileId: barber._id,
      breakDate: new Date(`${today()}T00:00:00.000Z`),
      startTime: "10:00",
      endTime: "10:30",
      durationMinutes: 30,
      reason: "Prayer",
    });

    await rejectBooking(barber.userId, bookingId, "Busy");
    expect((await entryOf(second)).statusId.name).toBe("WAITING");

    later(31);
    await runQueueCycle();
    expect((await bookingOf(second)).statusId.name).toBe("PENDING_BARBER");
  });

  it("removes the queue when the barber is off duty", async () => {
    const second = id();
    const { bookingId } = await book(id(), "17:00");
    await book(second, "17:00");
    await BarberSchedule.updateMany({}, { endTime: "09:30" });

    await rejectBooking(barber.userId, bookingId, "Leaving");

    expect(await bookingOf(second)).toBeNull();
    expect(await noticesFor(second)).toEqual(["QUEUE_EXPIRED"]);
  });

  it("lets a customer leave the queue and book again", async () => {
    const second = id();
    await book(id(), "14:00");
    const { queueId } = await book(second, "14:00");

    await expect(leaveQueue(String(queueId), String(id()))).rejects.toThrow("UNAUTHORIZED");
    await leaveQueue(String(queueId), String(second));

    expect(await getMyQueueEntry(second)).toBeNull();
    await expect(book(second, "16:00")).resolves.toMatchObject({ status: "PENDING_BARBER" });
  });
});
