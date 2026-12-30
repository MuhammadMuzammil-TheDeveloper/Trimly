import { describe, expect, it } from "@jest/globals";
import mongoose from "mongoose";

import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import "../../model/userModel.js";
import "../../model/branchModel.js";
import { getPendingBookingRequests } from "../../services/notification/notificationService.js";

const id = () => new mongoose.Types.ObjectId();

// Only the fields the query and the answer read.
const insert = (barberId, statusId, minutes, extra = {}) =>
  Booking.collection.insertOne({
    barberId,
    customerId: id(),
    branchId: id(),
    statusId,
    services: [{ name: "Haircut", durationMinutes: 30, price: 500 }],
    bookingDate: new Date("2030-01-01T00:00:00.000Z"),
    startTime: "12:00",
    endTime: "12:30",
    bufferMinutes: 5,
    holdExpiresAt: new Date(Date.now() + minutes * 60000),
    deletedAt: null,
    ...extra,
  });

describe("pending booking requests", () => {
  it("returns only this barber's unanswered, unexpired requests, soonest first", async () => {
    const pending = await Status.create({ type: "BOOKING", name: "PENDING_BARBER" });
    const confirmed = await Status.create({ type: "BOOKING", name: "CONFIRMED" });
    const barber = id();
    const later = await insert(barber, pending._id, 2);
    const sooner = await insert(barber, pending._id, 1);
    await insert(barber, pending._id, -1);
    await insert(barber, confirmed._id, 2);
    await insert(id(), pending._id, 2);
    await insert(barber, pending._id, 2, { deletedAt: new Date() });

    const rows = await getPendingBookingRequests(barber);

    expect(rows.map((row) => row.bookingId)).toEqual([String(sooner.insertedId), String(later.insertedId)]);
    expect(rows[0]).toMatchObject({ status: "PENDING_BARBER", totalDuration: 30, blockedDuration: 35, date: "2030-01-01" });
  });

  it("is empty before the statuses exist", async () => {
    expect(await getPendingBookingRequests(id())).toEqual([]);
  });
});
