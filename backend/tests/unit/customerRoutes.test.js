import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../../model/userModel.js";
import chatRoute from "../../route/chatRoute.js";
import reviewRoute from "../../route/reviewRoute.js";
import ownerRoute from "../../route/ownerRoute.js";
import customerRoute from "../../route/customerRoute.js";
import bookingRoute from "../../route/bookingRoute.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import Branch from "../../model/branchModel.js";
import Service from "../../model/serviceModel.js";
import Category from "../../model/categoryModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";

let server;
let base;

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET ||= "test-secret";
  const app = express();
  app.use(express.json());
  app.use("/api/chat", chatRoute);
  app.use("/api/reviews", reviewRoute);
  app.use("/api/owner", ownerRoute);
  app.use("/api/customer", customerRoute);
  app.use("/api/bookings", bookingRoute);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

const call = async (user, method, path, body) => {
  const token = jwt.sign(
    { id: String(user), roles: [] },
    process.env.JWT_ACCESS_SECRET,
  );
  const response = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
};

const makeUser = async (role, n) => {
  const _id = new mongoose.Types.ObjectId();
  await User.collection.insertOne({
    _id,
    email: `u${n}@test.local`,
    phone: `0300000001${n}`,
    roles: [role],
    deletedAt: null,
  });
  return _id;
};

describe("new customer module routes", () => {
  it("serves loyalty, reviews and conversations with role guards", async () => {
    const customer = await makeUser("CUSTOMER", 1);
    const owner = await makeUser("SALON_OWNER", 2);

    for (const path of [
      "/api/customer/me/loyalty",
      "/api/customer/me/loyalty/history",
      "/api/customer/me/reviews",
      "/api/chat/conversations",
    ]) {
      expect((await call(customer, "GET", path)).status).toBe(200);
    }
    expect((await call(owner, "GET", "/api/owner/reviews")).status).toBe(200);
    expect((await call(customer, "GET", "/api/owner/reviews")).status).toBe(403);
    expect((await call(owner, "POST", "/api/chat/conversations", {})).status).toBe(403);

    const id = String(new mongoose.Types.ObjectId());
    const messages = `/api/chat/conversations/${id}/messages`;
    expect((await call(customer, "GET", `${messages}?after=1&before=2`)).status).toBe(400);
    expect((await call(customer, "GET", messages)).status).toBe(404);
    expect((await call(customer, "PATCH", `/api/reviews/${id}`, { rating: 4 })).status).toBe(404);
    expect((await call(customer, "PATCH", `/api/reviews/${id}`, { rating: 6 })).status).toBe(400);
  });

  it("returns booking screen fields, quotes, categories and schedule", async () => {
    const customer = await makeUser("CUSTOMER", 3);
    const barber = await makeUser("BARBER", 4);
    const id = () => new mongoose.Types.ObjectId();
    const [branch, profile, service, booking] = [id(), id(), id(), id()];
    const status = await Status.create({ name: "CONFIRMED", type: "BOOKING" });

    await Branch.collection.insertOne({ _id: branch, name: "Test Salon", approvalStatus: "APPROVED", deletedAt: null });
    await BarberProfile.collection.insertOne({
      _id: profile, userId: barber, currentBranchId: branch, deletedAt: null,
    });
    await Service.collection.insertOne({
      _id: service, branchId: branch, name: "Haircut", price: 800,
      durationMinutes: 30, isActive: true, deletedAt: null,
    });
    await Category.collection.insertOne({
      branchId: branch, name: "Hair", isActive: true, deletedAt: null,
    });
    await BarberSchedule.collection.insertOne({
      barberProfileId: profile, dayOfWeek: "MONDAY",
      startTime: "10:00", endTime: "20:00", isWorkingDay: true,
    });
    await Booking.collection.insertOne({
      _id: booking, customerId: customer, barberId: barber, branchId: branch,
      statusId: status._id, bookingDate: new Date("2099-01-04T00:00:00.000Z"),
      startTime: "11:00", endTime: "11:30", totalAmount: 800,
      depositAmount: 240, services: [], deletedAt: null,
    });

    const expected = {
      statusId: { name: "CONFIRMED" },
      barberProfileId: String(profile),
      branchName: "Test Salon",
    };
    for (const path of ["/api/bookings", "/api/bookings/upcoming"]) {
      const list = await call(customer, "GET", path);
      expect(list.body.data.bookings[0]).toMatchObject(expected);
      // The app treats booking.status as text, so no object may appear there.
      expect(list.body.data.bookings[0].status).toBeUndefined();
    }
    const detail = await call(customer, "GET", `/api/bookings/${booking}`);
    expect(detail.body.data).toMatchObject({
      ...expected,
      canCancel: true,
      canReschedule: false,
      proposal: null,
      refund: null,
    });

    const quote = { barberProfileId: String(profile), serviceIds: [String(service)] };
    const quoted = await call(customer, "POST", "/api/bookings/quote", quote);
    expect(quoted.body.data).toMatchObject({ totalAmount: 800, depositAmount: 240 });
    const redeem = await call(customer, "POST", "/api/bookings/quote", { ...quote, redeemPoints: 5 });
    // Points can now be spent, so the quote needs the date and time of the booking.
    expect(redeem.status).toBe(400);
    expect(redeem.body.error.code).toBe("QUOTE_TIME_REQUIRED");

    const categories = await call(customer, "GET", `/api/customer/salons/${branch}/categories`);
    expect(categories.body.data).toMatchObject([{ name: "Hair" }]);
    const schedule = await call(customer, "GET", `/api/customer/barbers/${profile}/schedule`);
    expect(schedule.body.data.schedules[0]).toMatchObject({ dayOfWeek: "MONDAY" });
    const chats = await call(customer, "GET", "/api/customer/me/conversations");
    expect(chats.body.data.conversations).toEqual([]);
  });
});
