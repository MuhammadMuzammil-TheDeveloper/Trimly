import { describe, it, expect, beforeEach, beforeAll } from "@jest/globals";
import mongoose from "mongoose";
import "../../model/branchModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Payment from "../../model/paymentModel.js";
import LoyaltyEntry from "../../model/loyaltyEntryModel.js";

import { payDeposit } from "../../services/booking/bookingActionService.js";
import {
  startService,
  completeService,
  markNoShow,
} from "../../services/barber/barberOperationService.js";
import { calculateDeposit } from "../../config/bookingRules.js";

const id = () => new mongoose.Types.ObjectId();
const customerId = id();
const barberId = id();

let status;

beforeAll(async () => {
  await LoyaltyEntry.init();
});

const seed = async (withPaymentStatus = true) => {
  const docs = await Status.insertMany([
    ...[
      "PENDING_BARBER",
      "PENDING_CUSTOMER",
      "CONFIRMED",
      "IN_PROGRESS",
      "COMPLETED",
      "NO_SHOW",
      "EXPIRED",
      "CANCELLED",
    ].map((name) => ({ name, type: "BOOKING" })),
    ...(withPaymentStatus ? [{ name: "SUCCESS", type: "PAYMENT" }] : []),
  ]);
  status = Object.fromEntries(
    docs.filter((s) => s.type === "BOOKING").map((s) => [s.name, s]),
  );
};

// The appointment starts `minutesFromNow` minutes from now (negative: ago).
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

const makeBooking = (statusName, minutesFromNow = 120, extra = {}) =>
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

const awaitingPayment = (extra = {}) =>
  makeBooking("PENDING_CUSTOMER", 120, {
    appointmentCode: null,
    holdExpiresAt: new Date(Date.now() + 3 * 60 * 1000),
    ...extra,
  });

const statusOf = async (booking) =>
  (await Booking.findById(booking._id).populate("statusId")).statusId.name;

describe("Phase 9: paying the deposit", () => {
  beforeEach(() => seed());

  it("confirms the booking and writes the deposit payment", async () => {
    const booking = await awaitingPayment();

    const result = await payDeposit(customerId, booking._id);

    expect(result.status).toBe("CONFIRMED");
    expect(result.appointmentCode).toMatch(/^TRM-/);
    expect(result.amountPaid).toBe(240);
    expect(result.paymentMethod).toBe("JAZZCASH");
    const payments = await Payment.find({ bookingId: booking._id });
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      amount: 240,
      kind: "DEPOSIT",
      paymentGateway: "JAZZCASH",
    });
    expect(payments[0].transactionId).toMatch(/^MOCK-/);
    expect(await statusOf(booking)).toBe("CONFIRMED");
  });

  it("uses the payment method the customer chose", async () => {
    const booking = await awaitingPayment();

    const result = await payDeposit(customerId, booking._id, {
      paymentMethod: "EASYPAISA",
    });

    expect(result.paymentMethod).toBe("EASYPAISA");
    expect((await Payment.findOne({ bookingId: booking._id })).paymentGateway).toBe(
      "EASYPAISA",
    );
  });

  it("answers a second tap with the same result and no second payment", async () => {
    const booking = await awaitingPayment();

    const first = await payDeposit(customerId, booking._id);
    const again = await payDeposit(customerId, booking._id);

    expect(again.alreadyPaid).toBe(true);
    expect(again.appointmentCode).toBe(first.appointmentCode);
    expect(again.transactionId).toBe(first.transactionId);
    expect(await Payment.countDocuments({ bookingId: booking._id })).toBe(1);
  });

  it("makes one payment when two taps arrive together", async () => {
    const booking = await awaitingPayment();

    const [a, b] = await Promise.all([
      payDeposit(customerId, booking._id),
      payDeposit(customerId, booking._id),
    ]);

    expect(a.appointmentCode).toBe(b.appointmentCode);
    expect(await Payment.countDocuments({ bookingId: booking._id })).toBe(1);
  });

  it("refuses a booking that is not waiting for payment", async () => {
    const booking = await makeBooking("PENDING_BARBER");

    await expect(payDeposit(customerId, booking._id)).rejects.toThrow(
      "INVALID_STATE",
    );
    expect(await Payment.countDocuments({})).toBe(0);
  });

  it("expires the booking when the payment time has run out", async () => {
    const booking = await awaitingPayment({
      holdExpiresAt: new Date(Date.now() - 1000),
    });

    await expect(payDeposit(customerId, booking._id)).rejects.toThrow(
      "TIMER_EXPIRED",
    );
    expect(await statusOf(booking)).toBe("EXPIRED");
    expect(await Payment.countDocuments({})).toBe(0);
  });

  it("puts the booking back to waiting when the payment cannot be saved", async () => {
    await Status.deleteMany({ type: "PAYMENT" });
    const booking = await awaitingPayment();
    const hold = booking.holdExpiresAt;

    await expect(payDeposit(customerId, booking._id)).rejects.toThrow(
      "STATUS_NOT_FOUND_SUCCESS",
    );

    const saved = await Booking.findById(booking._id).populate("statusId");
    expect(saved.statusId.name).toBe("PENDING_CUSTOMER");
    expect(saved.appointmentCode).toBeNull();
    expect(saved.holdExpiresAt.getTime()).toBe(hold.getTime());
  });

  it("rounds the deposit to 2 decimals", () => {
    expect(calculateDeposit(800)).toBe(240);
    expect(calculateDeposit(833)).toBe(249.9);
  });
});

describe("Phase 9: starting a service", () => {
  beforeEach(() => seed());

  it("is refused before the appointment time", async () => {
    const booking = await makeBooking("CONFIRMED", 30);

    await expect(startService(barberId, booking._id, true)).rejects.toMatchObject({
      message: "TOO_EARLY_TO_START",
      details: { startsAt: expect.any(String) },
    });
    expect(await statusOf(booking)).toBe("CONFIRMED");
  });

  it("starts once the time has come and shows what is left to collect", async () => {
    const booking = await makeBooking("CONFIRMED", -2);

    const result = await startService(barberId, booking._id, true);

    expect(result.status).toBe("IN_PROGRESS");
    expect(result.totalAmount).toBe(800);
    expect(result.depositAmount).toBe(240);
    expect(result.remainingAmount).toBe(560);
  });

  it("can start late, as long as it was not marked a no-show", async () => {
    const booking = await makeBooking("CONFIRMED", -40);

    await expect(startService(barberId, booking._id, true)).resolves.toMatchObject({
      status: "IN_PROGRESS",
    });
  });
});

describe("Phase 9: completing a service", () => {
  beforeEach(() => seed());

  it("records the cash and awards points when the customer paid", async () => {
    const booking = await makeBooking("IN_PROGRESS", -30);

    const result = await completeService(barberId, booking._id, {
      customerPaid: true,
    });

    expect(result).toMatchObject({
      status: "COMPLETED",
      remainingAmount: 560,
      remainingPaid: true,
      pointsAwarded: 8,
    });
    const cash = await Payment.findOne({ bookingId: booking._id, kind: "REMAINING" });
    expect(cash).toMatchObject({ amount: 560, paymentGateway: "CASH" });
    const saved = await Booking.findById(booking._id);
    expect(saved.remainingPaid).toBe(true);
    expect(saved.remainingAmount).toBe(560);
  });

  it("completes without points when the customer did not pay, and keeps the amount", async () => {
    const booking = await makeBooking("IN_PROGRESS", -30);

    const result = await completeService(barberId, booking._id, {
      customerPaid: false,
    });

    expect(result).toMatchObject({
      status: "COMPLETED",
      remainingPaid: false,
      remainingAmount: 560,
      pointsAwarded: 0,
    });
    expect(result.message).toMatch(/560 is unpaid/);
    expect(await Payment.countDocuments({ bookingId: booking._id })).toBe(0);
    expect(await LoyaltyEntry.countDocuments({})).toBe(0);
    const saved = await Booking.findById(booking._id);
    expect(saved.remainingPaid).toBe(false);
    expect(saved.remainingAmount).toBe(560);
    expect(await statusOf(booking)).toBe("COMPLETED");
  });

  it("needs the barber to say whether the customer paid", async () => {
    const booking = await makeBooking("IN_PROGRESS", -30);

    await expect(completeService(barberId, booking._id, {})).rejects.toThrow(
      "PAYMENT_CONFIRMATION_REQUIRED",
    );
    expect(await statusOf(booking)).toBe("IN_PROGRESS");
  });

  it("keeps one cash record and one points entry when asked twice", async () => {
    const booking = await makeBooking("IN_PROGRESS", -30);

    await completeService(barberId, booking._id, { customerPaid: true });
    const again = await completeService(barberId, booking._id, {
      customerPaid: true,
    });

    expect(again.pointsAwarded).toBe(8);
    expect(
      await Payment.countDocuments({ bookingId: booking._id, kind: "REMAINING" }),
    ).toBe(1);
    expect(await LoyaltyEntry.countDocuments({})).toBe(1);
  });

  it("stays unpaid on a retry, even if the retry says paid", async () => {
    const booking = await makeBooking("IN_PROGRESS", -30);

    await completeService(barberId, booking._id, { customerPaid: false });
    const again = await completeService(barberId, booking._id, {
      customerPaid: true,
    });

    expect(again.remainingPaid).toBe(false);
    expect(again.pointsAwarded).toBe(0);
    expect(await Payment.countDocuments({ bookingId: booking._id })).toBe(0);
  });
});

describe("Phase 9: marking a no-show", () => {
  beforeEach(() => seed());

  it("is refused until 10 minutes after the start time", async () => {
    const booking = await makeBooking("CONFIRMED", -5);

    await expect(markNoShow(barberId, booking._id)).rejects.toMatchObject({
      message: "TOO_EARLY_FOR_NO_SHOW",
      details: { allowedAt: expect.any(String) },
    });
    expect(await statusOf(booking)).toBe("CONFIRMED");
  });

  it("marks the no-show and keeps the deposit", async () => {
    const booking = await makeBooking("CONFIRMED", -15);

    const result = await markNoShow(barberId, booking._id);

    expect(result).toMatchObject({
      status: "NO_SHOW",
      depositForfeited: true,
      forfeitedAmount: 240,
    });
    expect(await statusOf(booking)).toBe("NO_SHOW");
    const payment = await Payment.findOne({ bookingId: booking._id });
    expect(payment.forfeitedAt).toBeInstanceOf(Date);
    expect(payment.forfeitReason).toBe("Customer did not show up");
  });

  it("marks the existing payment instead of adding another", async () => {
    const booking = await awaitingPayment();
    await payDeposit(customerId, booking._id);
    await Booking.findByIdAndUpdate(booking._id, startIn(-15));

    await markNoShow(barberId, booking._id);

    expect(await Payment.countDocuments({ bookingId: booking._id })).toBe(1);
    expect((await Payment.findOne({ bookingId: booking._id })).forfeitedAt).toBeTruthy();
  });

  it("only applies to a confirmed booking", async () => {
    const booking = await makeBooking("PENDING_CUSTOMER", -15);

    await expect(markNoShow(barberId, booking._id)).rejects.toThrow(
      "INVALID_STATE",
    );
  });
});
