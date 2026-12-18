import { describe, it, expect, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import "../../model/branchModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Payment from "../../model/paymentModel.js";
import Refund from "../../model/refundModel.js";

import { cancelBooking } from "../../services/booking/cancelBookingService.js";
import { checkCancellationEligibility } from "../../services/booking/cancellationEligibilityService.js";
import { calculateRefund } from "../../services/booking/calculateRefundService.js";
import { getRefundStatus } from "../../services/booking/refundStatusService.js";
import { getCancellationDetails } from "../../services/booking/cancellationDetailsService.js";

const id = () => new mongoose.Types.ObjectId();
const customerId = id();
const serviceId = id();

let status;

const seed = async () => {
  const docs = await Status.insertMany([
    ...[
      "PENDING_BARBER",
      "PENDING_CUSTOMER",
      "PENDING_BARBER_APPROVAL",
      "CONFIRMED",
      "PENDING_CUSTOMER_RESCHEDULE",
      "CANCELLED",
      "COMPLETED",
    ].map((name) => ({ name, type: "BOOKING" })),
    { name: "PENDING", type: "REFUND" },
    { name: "SUCCESS", type: "PAYMENT" },
  ]);
  status = Object.fromEntries(
    docs.filter((s) => s.type === "BOOKING").map((s) => [s.name, s]),
  );
};

// A start time `minutesAhead` from now, as the Karachi date and "HH:MM".
const startIn = (minutesAhead) => {
  const pkt = new Date(Date.now() + minutesAhead * 60000 + 5 * 3600000);
  const hh = String(pkt.getUTCHours()).padStart(2, "0");
  const mm = String(pkt.getUTCMinutes()).padStart(2, "0");
  return {
    bookingDate: new Date(`${pkt.toISOString().slice(0, 10)}T00:00:00.000Z`),
    startTime: `${hh}:${mm}`,
    endTime: `${hh}:${mm}`,
  };
};

const makeBooking = (statusName, minutesAhead = 180, extra = {}) =>
  Booking.create({
    appointmentCode: `TRM-${Math.random().toString(36).slice(2, 10)}`,
    customerId,
    barberId: id(),
    branchId: id(),
    statusId: status[statusName]._id,
    ...startIn(minutesAhead),
    services: [{ serviceId, name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800,
    depositAmount: 240,
    isActive: true,
    ...extra,
  });

const cancel = (booking, reason = "Plans changed") =>
  cancelBooking(String(customerId), String(booking._id), { reason });

describe("Phase 8: customer cancellation and the deposit", () => {
  beforeEach(seed);

  describe("deposit already paid", () => {
    it("forfeits the deposit, writes the payment record and refunds nothing", async () => {
      const booking = await makeBooking("CONFIRMED", 600);

      const result = await cancel(booking);

      expect(result.status).toBe("CANCELLED");
      expect(result.isLateCancel).toBe(false);
      expect(result.cancelReason).toBe("Plans changed");
      expect(result.depositForfeited).toBe(true);
      expect(result.forfeitedAmount).toBe(240);

      const payments = await Payment.find({ bookingId: booking._id });
      expect(payments).toHaveLength(1);
      expect(payments[0].amount).toBe(240);
      expect(payments[0].forfeitedAt).toBeInstanceOf(Date);
      expect(payments[0].forfeitReason).toBe("Customer cancelled");
      expect(await Refund.countDocuments({})).toBe(0);
    });

    it("forfeits even a few minutes before the start, and marks it a late cancel", async () => {
      const booking = await makeBooking("CONFIRMED", 5);

      const result = await cancel(booking, "Emergency");

      expect(result.isLateCancel).toBe(true);
      expect(result.cancelReason).toBe("LATE_CANCEL: Emergency");
      expect(result.depositForfeited).toBe(true);
      const payment = await Payment.findOne({ bookingId: booking._id });
      expect(payment.forfeitReason).toBe("Customer cancelled late");
    });

    it("is not a late cancel at 61 minutes, but still forfeits", async () => {
      const booking = await makeBooking("CONFIRMED", 62);

      const result = await cancel(booking);

      expect(result.isLateCancel).toBe(false);
      expect(result.cancelReason).toBe("Plans changed");
      expect(result.depositForfeited).toBe(true);
    });

    it("marks the existing payment of an off-peak booking instead of adding one", async () => {
      const booking = await makeBooking("PENDING_BARBER_APPROVAL", 600, {
        isOffPeakBooking: true,
      });
      const payment = await Payment.create({
        bookingId: booking._id,
        statusId: (await Status.findOne({ name: "SUCCESS" }))._id,
        paymentGateway: "JAZZCASH",
        transactionId: "MOCK-existing",
        amount: 240,
      });

      await cancel(booking);

      expect(await Payment.countDocuments({ bookingId: booking._id })).toBe(1);
      const saved = await Payment.findById(payment._id);
      expect(saved.forfeitedAt).toBeInstanceOf(Date);
      expect(await Refund.countDocuments({})).toBe(0);
    });
  });

  describe("deposit not paid yet", () => {
    it.each(["PENDING_BARBER", "PENDING_CUSTOMER"])(
      "cancelling from %s loses nothing",
      async (statusName) => {
        const booking = await makeBooking(statusName, 600);

        const result = await cancel(booking);

        expect(result.status).toBe("CANCELLED");
        expect(result.depositForfeited).toBe(false);
        expect(result.forfeitedAmount).toBe(0);
        expect(await Payment.countDocuments({})).toBe(0);
        expect(await Refund.countDocuments({})).toBe(0);
      },
    );
  });

  describe("what the app gets back", () => {
    it("returns what is needed to reopen the slot screen", async () => {
      const booking = await makeBooking("CONFIRMED", 600);

      const { rebook } = await cancel(booking);

      expect(rebook.salonId).toBe(String(booking.branchId));
      expect(rebook.date).toBe(booking.bookingDate.toISOString().slice(0, 10));
      expect(rebook.serviceIds).toEqual([String(serviceId)]);
    });
  });

  describe("pending reschedule", () => {
    it("cannot be cancelled: the customer has to accept or reject", async () => {
      const booking = await makeBooking("PENDING_CUSTOMER_RESCHEDULE", 600);

      await expect(cancel(booking)).rejects.toMatchObject({
        statusCode: 409,
        code: "RESCHEDULE_PENDING",
      });

      const saved = await Booking.findById(booking._id).populate("statusId");
      expect(saved.statusId.name).toBe("PENDING_CUSTOMER_RESCHEDULE");
      expect(await Payment.countDocuments({})).toBe(0);
    });

    it("is reported as not eligible with the same code", async () => {
      const booking = await makeBooking("PENDING_CUSTOMER_RESCHEDULE", 600);

      const eligibility = await checkCancellationEligibility(
        String(customerId),
        String(booking._id),
      );

      expect(eligibility.eligible).toBe(false);
      expect(eligibility.code).toBe("RESCHEDULE_PENDING");
    });
  });

  describe("refused cancels", () => {
    it("refuses once the appointment has started", async () => {
      const booking = await makeBooking("CONFIRMED", -10);

      await expect(cancel(booking)).rejects.toMatchObject({
        statusCode: 409,
        code: "ALREADY_STARTED",
      });
    });

    it("refuses a booking that is already cancelled", async () => {
      const booking = await makeBooking("CONFIRMED", 600);
      await cancel(booking);

      await expect(cancel(booking)).rejects.toMatchObject({
        code: "ALREADY_CANCELLED",
      });
      expect(await Payment.countDocuments({ bookingId: booking._id })).toBe(1);
    });

    it("refuses a completed booking", async () => {
      const booking = await makeBooking("COMPLETED", 600);

      await expect(cancel(booking)).rejects.toMatchObject({
        code: "ALREADY_COMPLETED",
      });
    });

    it("still needs a reason", async () => {
      const booking = await makeBooking("CONFIRMED", 600);

      await expect(
        cancelBooking(String(customerId), String(booking._id), {}),
      ).rejects.toThrow("Cancellation reason");
    });
  });

  describe("eligibility and estimate agree with the cancel", () => {
    it("tells a paid customer the deposit is forfeited, without a late flag early on", async () => {
      const booking = await makeBooking("CONFIRMED", 600);

      const eligibility = await checkCancellationEligibility(
        String(customerId),
        String(booking._id),
      );
      const estimate = await calculateRefund(String(customerId), String(booking._id));

      expect(eligibility).toMatchObject({
        eligible: true,
        depositPaid: true,
        forfeitsDeposit: true,
        isLateCancel: false,
      });
      expect(estimate).toMatchObject({
        cancellationEligible: true,
        refundPercentage: 0,
        estimatedRefundAmount: 0,
        forfeitedAmount: 240,
        isLateCancel: false,
      });
      expect(estimate.reason).toMatch(/non-refundable/);
    });

    it("flags a late cancel in the estimate", async () => {
      const booking = await makeBooking("CONFIRMED", 20);

      const estimate = await calculateRefund(String(customerId), String(booking._id));

      expect(estimate.isLateCancel).toBe(true);
      expect(estimate.forfeitedAmount).toBe(240);
    });

    it("says nothing is lost before the deposit is paid", async () => {
      const booking = await makeBooking("PENDING_BARBER", 600);

      const eligibility = await checkCancellationEligibility(
        String(customerId),
        String(booking._id),
      );
      const estimate = await calculateRefund(String(customerId), String(booking._id));

      expect(eligibility.eligible).toBe(true);
      expect(eligibility.forfeitsDeposit).toBe(false);
      expect(estimate.forfeitedAmount).toBe(0);
      expect(estimate.estimatedRefundAmount).toBe(0);
    });
  });

  describe("after the cancel", () => {
    it("shows the deposit as not refundable", async () => {
      const booking = await makeBooking("CONFIRMED", 600);
      await cancel(booking);

      const refund = await getRefundStatus(String(customerId), String(booking._id));
      const details = await getCancellationDetails(
        String(customerId),
        String(booking._id),
      );

      expect(refund.refundStatus).toBe("NOT_REFUNDABLE");
      expect(refund.forfeitedAmount).toBe(240);
      expect(details.payment.depositForfeited).toBe(true);
      expect(details.payment.forfeitReason).toBe("Customer cancelled");
    });

    it("finds a real refund record (for example after a rejected reschedule)", async () => {
      const booking = await makeBooking("CANCELLED", 600);
      const payment = await Payment.create({
        bookingId: booking._id,
        statusId: (await Status.findOne({ name: "SUCCESS" }))._id,
        paymentGateway: "JAZZCASH",
        transactionId: "MOCK-refunded",
        amount: 240,
      });
      await Refund.create({
        bookingId: booking._id,
        paymentId: payment._id,
        amount: 240,
        reason: "Customer rejected reschedule",
        statusId: (await Status.findOne({ type: "REFUND" }))._id,
      });

      const refund = await getRefundStatus(String(customerId), String(booking._id));

      expect(refund.refundStatus).toBe("PENDING");
      expect(refund.refundAmount).toBe(240);
    });
  });
});
