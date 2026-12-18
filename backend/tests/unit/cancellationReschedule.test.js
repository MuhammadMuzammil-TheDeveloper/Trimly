import { describe, it, expect } from "@jest/globals";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";

import { barberRespondToOffPeak } from "../../services/booking/offPeakBookingService.js";
import { cancelBooking } from "../../services/booking/cancelBookingService.js";

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────

const seedStatuses = async () => {
  await Status.insertMany([
    { name: "CONFIRMED", type: "BOOKING" },
    { name: "PENDING_BARBER_APPROVAL", type: "BOOKING" },
    { name: "PENDING_CUSTOMER_RESCHEDULE", type: "BOOKING" },
    { name: "CANCELLED", type: "BOOKING" },
    { name: "REJECTED", type: "BOOKING" },
    { name: "PENDING", type: "REFUND" },
    { name: "SUCCESS", type: "PAYMENT" },
  ]);
};

// Creates a booking with startTime = now + minutesAhead (in PKT)
const makeFutureBookingData = (minutesAhead) => {
  const now = new Date();
  const futureUtc = new Date(now.getTime() + minutesAhead * 60 * 1000);
  // PKT = UTC + 5 hours
  const futurePkt = new Date(futureUtc.getTime() + 5 * 60 * 60 * 1000);

  const pktDateStr = futurePkt.toISOString().split("T")[0];
  const bookingDate = new Date(pktDateStr + "T00:00:00.000Z");

  const startTime = `${String(futurePkt.getUTCHours()).padStart(2, "0")}:${String(futurePkt.getUTCMinutes()).padStart(2, "0")}`;

  const endPkt = new Date(futurePkt.getTime() + 30 * 60 * 1000);
  const endTime = `${String(endPkt.getUTCHours()).padStart(2, "0")}:${String(endPkt.getUTCMinutes()).padStart(2, "0")}`;

  return { bookingDate, startTime, endTime };
};

const createBooking = async (overrides = {}) => {
  const status = await Status.findOne({
    name: overrides.statusName || "CONFIRMED",
    type: "BOOKING",
  });
  return await Booking.create({
    appointmentCode: `TRM-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    customerId: "507f1f77bcf86cd799439011",
    barberId: "507f1f77bcf86cd799439012",
    branchId: "507f1f77bcf86cd799439013",
    statusId: status._id,
    bookingDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    startTime: "10:00",
    endTime: "10:30",
    services: [{ name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800,
    depositAmount: 240,
    isActive: true,
    isOffPeakBooking: false,
    ...overrides,
  });
};

// ─────────────────────────────────────────────
// TESTS
// ─────────────────────────────────────────────

describe("P4-33 — Cancellation & off-peak policy (reschedule: rescheduleBooking.test.js)", () => {
  beforeEach(async () => {
    await seedStatuses();
  });

  // ══════════════════════════════════════════
  // RULE 1 — Late cancel detection (60 min)
  // ══════════════════════════════════════════

  it("Rule 1: cancel within 60 min of start → LATE_CANCEL prefix added", async () => {
    const { bookingDate, startTime, endTime } = makeFutureBookingData(30); // 30 min ahead
    const booking = await createBooking({ bookingDate, startTime, endTime });

    const result = await cancelBooking(
      booking.customerId.toString(),
      booking._id.toString(),
      { reason: "Emergency" },
    );

    expect(result.status).toBe("CANCELLED");
    expect(result.cancelReason).toContain("LATE_CANCEL");
  });

  it("Rule 1 (negative): cancel > 60 min before start → no LATE_CANCEL prefix", async () => {
    const { bookingDate, startTime, endTime } = makeFutureBookingData(180); // 3 hours ahead
    const booking = await createBooking({ bookingDate, startTime, endTime });

    const result = await cancelBooking(
      booking.customerId.toString(),
      booking._id.toString(),
      { reason: "Plans changed" },
    );

    expect(result.cancelReason).not.toContain("LATE_CANCEL");
    expect(result.cancelReason).toBe("Plans changed");
  });

  // ══════════════════════════════════════════
  // RULE 3 — Off-peak barber response cutoff (1 hour)
  // ══════════════════════════════════════════

  it("Rule 3: off-peak booking within 1 hour of start → TOO_LATE_TO_ACT", async () => {
    const { bookingDate, startTime, endTime } = makeFutureBookingData(30);
    const booking = await createBooking({
      statusName: "PENDING_BARBER_APPROVAL",
      isOffPeakBooking: true,
      bookingDate,
      startTime,
      endTime,
    });

    await expect(
      barberRespondToOffPeak(
        booking.barberId.toString(),
        booking._id.toString(),
        "ACCEPT",
      ),
    ).rejects.toThrow("TOO_LATE_TO_ACT");
  });

  it("Rule 3 (happy): off-peak booking 3 hours ahead → ACCEPT allowed → CONFIRMED", async () => {
    const { bookingDate, startTime, endTime } = makeFutureBookingData(180);
    const booking = await createBooking({
      statusName: "PENDING_BARBER_APPROVAL",
      isOffPeakBooking: true,
      bookingDate,
      startTime,
      endTime,
    });

    const result = await barberRespondToOffPeak(
      booking.barberId.toString(),
      booking._id.toString(),
      "ACCEPT",
    );

    expect(result.message).toContain("confirmed");

    const updated = await Booking.findById(booking._id).populate("statusId");
    expect(updated.statusId.name).toBe("CONFIRMED");
  });

});