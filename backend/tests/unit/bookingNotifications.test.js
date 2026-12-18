import { describe, it, expect, beforeEach, afterAll, jest } from "@jest/globals";
import http from "node:http";
import mongoose from "mongoose";
import { Expo } from "expo-server-sdk";
import "../../model/branchModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Payment from "../../model/paymentModel.js";
import Notification from "../../model/notificationModel.js";
import User from "../../model/userModel.js";
import LoyaltyEntry from "../../model/loyaltyEntryModel.js";

import { initializeSocket, getIO } from "../../config/socket.js";
import {
  acceptBooking,
  rejectBooking,
} from "../../services/booking/bookingActionService.js";
import { barberRespondToOffPeak } from "../../services/booking/offPeakBookingService.js";
import { cancelBooking } from "../../services/booking/cancelBookingService.js";
import {
  startService,
  completeService,
  markNoShow,
} from "../../services/barber/barberOperationService.js";
import { barberRescheduleSchema } from "../../validation/booking/bookingActionValidation.js";
import {
  findDeadTokens,
  sendExpoPushNotification,
} from "../../services/notification/expoPushService.js";
import { registerPushToken } from "../../repository/pushTokenRepository.js";

const id = () => new mongoose.Types.ObjectId();
const customerId = id();
const barberId = id();

let status;

const seed = async () => {
  const docs = await Status.insertMany([
    ...[
      "PENDING_BARBER",
      "PENDING_CUSTOMER",
      "PENDING_BARBER_APPROVAL",
      "CONFIRMED",
      "IN_PROGRESS",
      "COMPLETED",
      "NO_SHOW",
      "CANCELLED",
      "REJECTED",
      "EXPIRED",
    ].map((name) => ({ name, type: "BOOKING" })),
    { name: "SUCCESS", type: "PAYMENT" },
    { name: "PENDING", type: "REFUND" },
  ]);
  status = Object.fromEntries(
    docs.filter((s) => s.type === "BOOKING").map((s) => [s.name, s]),
  );
};

const startIn = (minutesFromNow) => {
  const pkt = new Date(Date.now() + minutesFromNow * 60000 + 5 * 3600000);
  const hh = String(pkt.getUTCHours()).padStart(2, "0");
  const mm = String(pkt.getUTCMinutes()).padStart(2, "0");
  return {
    bookingDate: new Date(`${pkt.toISOString().slice(0, 10)}T00:00:00.000Z`),
    startTime: `${hh}:${mm}`,
    endTime: `${hh}:${mm}`,
  };
};

const makeBooking = (statusName, minutesFromNow = 300, extra = {}) =>
  Booking.create({
    appointmentCode: `TRM-${Math.random().toString(36).slice(2, 10)}`,
    customerId,
    barberId,
    branchId: id(),
    statusId: status[statusName]._id,
    ...startIn(minutesFromNow),
    services: [{ serviceId: id(), name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800,
    depositAmount: 240,
    isActive: true,
    ...extra,
  });

const noticesOf = (userId, type) => Notification.find({ userId, type });

beforeEach(async () => {
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  await seed();
});

describe("booking event notifications", () => {
  it("tells the customer when the barber accepts, with the payment deadline", async () => {
    const hold = new Date(Date.now() + 2 * 60 * 1000);
    const booking = await makeBooking("PENDING_BARBER", 300, { holdExpiresAt: hold });

    await acceptBooking(barberId, booking._id);

    const [note] = await noticesOf(customerId, "BOOKING_ACCEPTED");
    expect(note.message).toMatch(/pay the deposit of PKR 240 within 3 minutes/);
    expect(note.data.depositAmount).toBe(240);
    expect(new Date(note.data.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(note.data.bookingId).toBe(String(booking._id));
  });

  it("tells the barber when the customer cancels, with the reason", async () => {
    const booking = await makeBooking("CONFIRMED", 600);

    await cancelBooking(String(customerId), String(booking._id), {
      reason: "Plans changed",
    });

    const [note] = await noticesOf(barberId, "BOOKING_CANCELLED");
    expect(note.message).toMatch(/Reason: Plans changed\./);
    expect(note.message).toMatch(/slot is free again/);
    expect(note.data).toMatchObject({ reason: "Plans changed", isLateCancel: false });
  });

  it("marks a late cancel for the barber without the internal prefix", async () => {
    const booking = await makeBooking("CONFIRMED", 20);

    await cancelBooking(String(customerId), String(booking._id), {
      reason: "Emergency",
    });

    const [note] = await noticesOf(barberId, "BOOKING_CANCELLED");
    expect(note.data.isLateCancel).toBe(true);
    expect(note.message).not.toMatch(/LATE_CANCEL/);
  });

  it("tells the customer about a no-show and the kept deposit", async () => {
    const booking = await makeBooking("CONFIRMED", -15);

    await markNoShow(barberId, booking._id);

    const [note] = await noticesOf(customerId, "BOOKING_NO_SHOW");
    expect(note.message).toMatch(/deposit of PKR 240 is not refunded/);
    expect(note.data.depositForfeited).toBe(true);
  });

  it("tells the customer about points when the visit is completed and paid", async () => {
    await LoyaltyEntry.init();
    const booking = await makeBooking("IN_PROGRESS", -30);

    await completeService(barberId, booking._id, { customerPaid: true });

    const [note] = await noticesOf(customerId, "BOOKING_COMPLETED");
    expect(note.message).toMatch(/earned 8 loyalty points/);
    expect(note.data).toMatchObject({ pointsAwarded: 8, remainingPaid: true });
  });

  it("tells the customer about the unpaid amount instead", async () => {
    const booking = await makeBooking("IN_PROGRESS", -30);

    await completeService(barberId, booking._id, { customerPaid: false });

    const [note] = await noticesOf(customerId, "BOOKING_COMPLETED");
    expect(note.message).toMatch(/PKR 560 is still unpaid/);
    expect(note.data).toMatchObject({ remainingPaid: false, remainingAmount: 560 });
  });

  it("sends each of these once, even if the action is repeated", async () => {
    const booking = await makeBooking("IN_PROGRESS", -30);

    await completeService(barberId, booking._id, { customerPaid: true });
    await completeService(barberId, booking._id, { customerPaid: true });

    expect(await noticesOf(customerId, "BOOKING_COMPLETED")).toHaveLength(1);
  });

  it("gives the customer the barber's reason for a rejection", async () => {
    const hold = new Date(Date.now() + 2 * 60 * 1000);
    const booking = await makeBooking("PENDING_BARBER", 300, { holdExpiresAt: hold });

    await rejectBooking(barberId, booking._id, "Busy that day");

    const [note] = await noticesOf(customerId, "BOOKING_REJECTED");
    expect(note.message).toMatch(/Reason: Busy that day\./);
  });

  it("gives the customer the reason for an off-peak rejection", async () => {
    const booking = await makeBooking("PENDING_BARBER_APPROVAL", 300, {
      isOffPeakBooking: true,
    });
    await Payment.create({
      bookingId: booking._id,
      statusId: (await Status.findOne({ type: "PAYMENT" }))._id,
      paymentGateway: "JAZZCASH",
      transactionId: "MOCK-offpeak",
      amount: 240,
    });

    await barberRespondToOffPeak(barberId, booking._id, "REJECT", "Too busy");

    const [note] = await noticesOf(customerId, "OFF_PEAK_REJECTED");
    expect(note.message).toMatch(/Reason: Too busy\./);
    expect(note.message).toMatch(/deposit will be refunded/);
  });
});

describe("barber reschedule reason", () => {
  it("is required, between 3 and 500 characters", () => {
    const ok = { newStartTime: "10:00", reason: "Barber is unwell" };
    expect(barberRescheduleSchema.validate(ok).error).toBeUndefined();
    expect(barberRescheduleSchema.validate({ newStartTime: "10:00" }).error.message)
      .toMatch(/why the appointment must move/);
    expect(barberRescheduleSchema.validate({ ...ok, reason: "ab" }).error).toBeDefined();
    expect(
      barberRescheduleSchema.validate({ ...ok, reason: "x".repeat(501) }).error,
    ).toBeDefined();
  });
});

describe("live booking status event", () => {
  let server;
  let emits;

  const statusEvents = () =>
    emits.filter((e) => e.event === "booking:status-changed");

  beforeEach(() => {
    if (!server) {
      server = http.createServer();
      initializeSocket(server);
    }
    emits = [];
    jest.spyOn(getIO(), "to").mockImplementation((room) => ({
      emit: (event, payload) => emits.push({ room, event, payload }),
    }));
  });

  afterAll(() => {
    getIO().close();
  });

  it("goes to the customer when the barber accepts", async () => {
    const hold = new Date(Date.now() + 2 * 60 * 1000);
    const booking = await makeBooking("PENDING_BARBER", 300, { holdExpiresAt: hold });

    await acceptBooking(barberId, booking._id);

    expect(statusEvents()).toEqual([
      {
        room: `user:${customerId}`,
        event: "booking:status-changed",
        payload: {
          bookingId: String(booking._id),
          status: "PENDING_CUSTOMER",
          type: "BOOKING_ACCEPTED",
        },
      },
    ]);
  });

  it("goes to the barber when the customer cancels", async () => {
    const booking = await makeBooking("CONFIRMED", 600);

    await cancelBooking(String(customerId), String(booking._id), { reason: "Busy" });

    expect(statusEvents().map((e) => [e.room, e.payload.status])).toEqual([
      [`user:${barberId}`, "CANCELLED"],
    ]);
  });

  it("goes to both when a service starts", async () => {
    const booking = await makeBooking("CONFIRMED", -2);

    await startService(barberId, booking._id, true);

    expect(statusEvents().map((e) => [e.room, e.payload.status]).sort()).toEqual(
      [
        [`user:${barberId}`, "IN_PROGRESS"],
        [`user:${customerId}`, "IN_PROGRESS"],
      ].sort(),
    );
  });
});

describe("push token hygiene", () => {
  const dead = "ExponentPushToken[dead-token]";
  const alive = "ExponentPushToken[alive-token]";

  const insertUser = (pushTokens) => {
    const _id = id();
    return User.collection
      .insertOne({
        _id,
        name: "U",
        email: `${_id}@test.local`,
        phone: String(_id).slice(-11),
        deletedAt: null,
        pushTokens: pushTokens.map((token) => ({ token, platform: "android" })),
      })
      .then(() => _id);
  };

  const tokensOf = async (userId) =>
    (await User.findById(userId).select("_id pushTokens").lean()).pushTokens.map((t) => t.token);

  it("finds the tokens Expo says are gone", () => {
    const messages = [{ to: dead }, { to: alive }];
    const tickets = [
      { status: "error", details: { error: "DeviceNotRegistered" } },
      { status: "ok", id: "1" },
    ];

    expect(findDeadTokens(messages, tickets)).toEqual([dead]);
  });

  it("keeps a token after other errors", () => {
    const messages = [{ to: dead }];
    const tickets = [{ status: "error", details: { error: "MessageRateExceeded" } }];

    expect(findDeadTokens(messages, tickets)).toEqual([]);
  });

  it("removes a dead token from every account after a send", async () => {
    const user = await insertUser([dead, alive]);
    const other = await insertUser([dead]);
    jest.spyOn(Expo.prototype, "sendPushNotificationsAsync").mockResolvedValue([
      { status: "error", details: { error: "DeviceNotRegistered" } },
      { status: "ok", id: "1" },
    ]);

    await sendExpoPushNotification({
      userId: user,
      bookingId: id(),
      type: "BOOKING_ACCEPTED",
      title: "t",
      message: "m",
    });

    expect(await tokensOf(user)).toEqual([alive]);
    expect(await tokensOf(other)).toEqual([]);
  });

  it("keeps the tokens when everything was delivered", async () => {
    const user = await insertUser([alive]);
    jest.spyOn(Expo.prototype, "sendPushNotificationsAsync").mockResolvedValue([
      { status: "ok", id: "1" },
    ]);

    await sendExpoPushNotification({
      userId: user,
      bookingId: id(),
      type: "BOOKING_ACCEPTED",
      title: "t",
      message: "m",
    });

    expect(await tokensOf(user)).toEqual([alive]);
  });

  it("gives a token to the account that registers it last", async () => {
    const first = await insertUser([alive]);
    const second = await insertUser([]);

    await registerPushToken(second, alive, "ios");

    expect(await tokensOf(first)).toEqual([]);
    expect(await tokensOf(second)).toEqual([alive]);
  });
});
