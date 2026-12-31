import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import User from "../../model/userModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberLeave from "../../model/barberLeaveModel.js";
import "../../model/branchModel.js"; // the barber profile lookup populates the salon
import whatsappTestRoute from "../../route/whatsappTestRoute.js";
import { addTemporaryLeave } from "../../services/barber/barberAvailabilityService.js";
import { startWhatsAppReminderJob } from "../../jobs/whatsappReminderJob.js";

const id = () => new mongoose.Types.ObjectId();
const DATE = "2030-06-10";

describe("Leave cannot cover a booking", () => {
  const barberUserId = id();
  const statuses = {};

  beforeEach(async () => {
    for (const name of ["CONFIRMED", "CANCELLED", "COMPLETED", "PENDING_BARBER", "PENDING_CUSTOMER_RESCHEDULE"]) {
      statuses[name] = (await Status.create({ name, type: "BOOKING" }))._id;
    }
    await BarberProfile.create({ userId: barberUserId, currentBranchId: id() });
  });

  // Inserted directly: only the fields the leave check reads matter here.
  const addBooking = (status, extra = {}) =>
    Booking.collection.insertOne({
      barberId: barberUserId,
      bookingDate: new Date(`${DATE}T00:00:00.000Z`),
      startTime: "10:00",
      endTime: "10:30",
      statusId: statuses[status],
      deletedAt: null,
      ...extra,
    });

  const leave = (startTime = "09:00", endTime = "12:00") =>
    addTemporaryLeave(barberUserId, { leaveDate: DATE, startTime, endTime, reason: "Family" });

  it("refuses a leave over a confirmed booking and saves nothing", async () => {
    await addBooking("CONFIRMED");
    await expect(leave()).rejects.toThrow("LEAVE_HAS_BOOKINGS");
    expect(await BarberLeave.countDocuments()).toBe(0);
  });

  it("refuses a leave over a request still inside its hold", async () => {
    await addBooking("PENDING_BARBER", { holdExpiresAt: new Date(Date.now() + 60000) });
    await expect(leave()).rejects.toThrow("LEAVE_HAS_BOOKINGS");
  });

  it("refuses a leave over a proposed new time the customer has not answered", async () => {
    await addBooking("PENDING_CUSTOMER_RESCHEDULE", {
      startTime: "16:00",
      endTime: "16:30",
      rescheduleProposedDate: new Date(`${DATE}T00:00:00.000Z`),
      rescheduleProposedStartTime: "10:00",
      rescheduleProposedEndTime: "10:30",
    });
    await expect(leave()).rejects.toThrow("LEAVE_HAS_BOOKINGS");
  });

  it("allows a leave next to a booking", async () => {
    await addBooking("CONFIRMED");
    await expect(leave("10:30", "12:00")).resolves.toBeDefined();
  });

  it("ignores cancelled, completed and expired requests", async () => {
    await addBooking("CANCELLED");
    await addBooking("COMPLETED");
    await addBooking("PENDING_BARBER", { holdExpiresAt: new Date(Date.now() - 60000) });
    await expect(leave()).resolves.toBeDefined();
  });
});

describe("WhatsApp test routes need an admin", () => {
  let server;
  let base;
  const secret = process.env.JWT_ACCESS_SECRET;

  beforeEach(async () => {
    process.env.JWT_ACCESS_SECRET = "test-secret";
    const app = express();
    app.use(express.json());
    app.use("/api/whatsapp", whatsappTestRoute);
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    base = `http://127.0.0.1:${server.address().port}/api/whatsapp`;
  });

  afterEach(async () => {
    process.env.JWT_ACCESS_SECRET = secret;
    await new Promise((resolve) => server.close(resolve));
  });

  const tokenFor = async (role) => {
    const user = await User.create({
      name: "Test User",
      email: `${role.toLowerCase()}@example.com`,
      phone: role === "ADMIN" ? "03900000001" : "03900000002",
      password: "x",
      roles: [role],
    });
    return jwt.sign({ id: String(user._id), roles: user.roles }, "test-secret");
  };

  const calls = [
    ["POST", "/test"],
    ["POST", `/test-reminder/${id()}`],
    ["GET", `/reminders/${id()}`],
  ];
  const call = (method, url, token) =>
    fetch(base + url, {
      method,
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
      ...(method === "POST" && { body: "{}" }),
    });

  it("answers 401 without a token", async () => {
    for (const [method, url] of calls) {
      expect((await call(method, url)).status).toBe(401);
    }
  });

  it("answers 403 to a customer", async () => {
    const token = await tokenFor("CUSTOMER");
    for (const [method, url] of calls) {
      expect((await call(method, url, token)).status).toBe(403);
    }
  });

  it("lets an admin read the reminder logs", async () => {
    const token = await tokenFor("ADMIN");
    expect((await call("GET", `/reminders/${id()}`, token)).status).toBe(200);
  });
});

describe("WhatsApp reminder job", () => {
  it("does not start unless it is switched on", () => {
    const before = process.env.WHATSAPP_REMINDERS_ENABLED;
    delete process.env.WHATSAPP_REMINDERS_ENABLED;
    const log = jest.spyOn(console, "log").mockImplementation(() => {});

    startWhatsAppReminderJob();

    expect(log).toHaveBeenCalledWith(expect.stringContaining("WhatsApp reminders are off"));
    log.mockRestore();
    if (before !== undefined) process.env.WHATSAPP_REMINDERS_ENABLED = before;
  });
});
