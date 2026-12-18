import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import Branch from "../../model/branchModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import BarberSchedule from "../../model/barberScheduleModel.js";
import BarberBreak from "../../model/barberBreakModel.js";
import BarberLeave from "../../model/barberLeaveModel.js";
import Status from "../../model/statusModel.js";
import User from "../../model/userModel.js";
import {
  getRecommendedBarbers,
  getAllRecommendations,
} from "../../services/customer/recommendationService.js";

const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
const MONDAY = "2030-06-10";
const TUESDAY = "2030-06-11";
const id = () => new mongoose.Types.ObjectId();
const day = (date) => new Date(`${date}T00:00:00.000Z`);
const karachi = (date, time) => new Date(`${date}T${time}:00.000+05:00`);
const setNow = (time, date = MONDAY) => jest.setSystemTime(karachi(date, time));

let customerId;
let branch;
let phone = 0;

beforeEach(async () => {
  jest.useFakeTimers({
    now: karachi(MONDAY, "12:10"),
    doNotFake: ["hrtime", "nextTick", "performance", "queueMicrotask", "setImmediate",
      "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout"],
  });
  customerId = String(id());
  branch = await Branch.create({
    ownerId: id(),
    approvalStatus: "APPROVED",
    city: "Karachi",
    name: "Style Studio",
    address: "Street 1",
    area: "Clifton",
    location: { type: "Point", coordinates: [67.03, 24.81] },
  });
});

afterEach(() => jest.useRealTimers());

const makeBarber = async (name, extra = {}) => {
  phone += 1;
  const user = await User.create({
    name,
    email: `barber${phone}@test.com`,
    phone: `0300${String(phone).padStart(7, "0")}`,
    password: "Password123!",
    roles: ["BARBER"],
  });
  const profile = await BarberProfile.create({
    userId: user._id,
    currentBranchId: branch._id,
    isAvailable: true,
    ...extra,
  });
  await BarberSchedule.insertMany(
    DAYS.map((dayOfWeek) => ({
      barberProfileId: profile._id,
      dayOfWeek,
      startTime: "09:00",
      endTime: "17:00",
      isWorkingDay: true,
    })),
  );
  return profile;
};

const takeBreak = (profile, startTime, endTime) =>
  BarberBreak.create({
    barberProfileId: profile._id,
    breakDate: day(MONDAY),
    startTime,
    endTime,
    durationMinutes: 30,
    reason: "Prayer",
  });

const takeLeave = (profile, startTime, endTime, date = MONDAY) =>
  BarberLeave.create({
    barberProfileId: profile._id,
    leaveDate: day(date),
    startTime,
    endTime,
    reason: "Personal",
  });

const recommend = async (filters) =>
  (await getRecommendedBarbers(customerId, filters)).groups;
const names = (list) => list.map((b) => b.name);

describe("recommended barbers grouped by availability", () => {
  it("separates available, on break and on leave, in that order", async () => {
    await makeBarber("Hamza");
    await takeBreak(await makeBarber("Bilal"), "12:00", "12:30");
    await takeLeave(await makeBarber("Chand"), "12:00", "14:00");

    const result = await getRecommendedBarbers(customerId);

    expect(names(result.groups.available)).toEqual(["Hamza"]);
    expect(names(result.groups.onBreak)).toEqual(["Bilal"]);
    expect(names(result.groups.onLeave)).toEqual(["Chand"]);
    expect(names(result.recommendations)).toEqual(["Hamza", "Bilal", "Chand"]);
    expect(result.groups.onBreak[0].availability).toEqual({
      status: "ON_BREAK",
      isBookable: false,
      backOn: MONDAY,
      backAt: "12:30",
      reason: "Prayer",
    });
    expect(result.groups.onLeave[0].availability).toMatchObject({
      status: "ON_LEAVE",
      isBookable: true,
      backOn: MONDAY,
      backAt: "14:00",
      bookingFlow: "OFF_PEAK",
      offPeakDate: MONDAY,
    });
  });

  it("gives the next duty day when the leave covers the whole day", async () => {
    await takeLeave(await makeBarber("Chand"));

    const [barber] = (await recommend()).onLeave;

    expect(barber.availability).toMatchObject({
      backOn: TUESDAY,
      backAt: null,
      offPeakDate: TUESDAY,
      isBookable: true,
    });
  });

  it("treats salon-marked unavailability as leave", async () => {
    await makeBarber("Dated", {
      unavailableFrom: day(MONDAY),
      unavailableTo: day(MONDAY),
    });
    await makeBarber("Switched", { isAvailable: false });

    const { available, onLeave } = await recommend();
    const byName = Object.fromEntries(onLeave.map((b) => [b.name, b.availability]));

    expect(available).toEqual([]);
    expect(byName.Dated).toMatchObject({ backOn: TUESDAY, isBookable: true });
    expect(byName.Switched).toEqual({
      status: "ON_LEAVE",
      isBookable: false,
      backOn: null,
      backAt: null,
    });
  });

  it("ignores a break or leave that has not started or is already over", async () => {
    await takeBreak(await makeBarber("Later"), "15:00", "15:30");
    await takeBreak(await makeBarber("Done"), "11:00", "11:30");
    await takeLeave(await makeBarber("Evening"), "16:00", "17:00");

    const { available, onBreak, onLeave } = await recommend();

    expect(available).toHaveLength(3);
    expect(onBreak).toEqual([]);
    expect(onLeave).toEqual([]);
    expect(available[0].availability).toEqual({
      status: "AVAILABLE",
      isBookable: true,
      bookingFlow: "TIMER",
      offPeakDate: null,
    });
  });

  it("keeps an off-duty barber available, as an off-peak booking", async () => {
    await makeBarber("Hamza");
    setNow("20:00");

    const [barber] = (await recommend()).available;

    expect(barber.availability).toMatchObject({
      bookingFlow: "OFF_PEAK",
      offPeakDate: TUESDAY,
    });
  });

  it("applies the limit per group, so a favourite on leave still shows", async () => {
    const favourite = await makeBarber("Zed Favourite");
    await makeBarber("Amir");
    await makeBarber("Babar");
    await takeLeave(favourite);
    const status = await Status.create({ name: "COMPLETED", type: "BOOKING" });
    await Booking.create({
      customerId,
      barberId: favourite.userId,
      branchId: branch._id,
      statusId: status._id,
      bookingDate: day("2030-06-01"),
      startTime: "10:00",
      endTime: "10:30",
      totalAmount: 500,
      depositAmount: 0,
    });

    const { available, onLeave } = await recommend({ limit: 1 });

    expect(available).toHaveLength(1);
    expect(names(onLeave)).toEqual(["Zed Favourite"]);
    expect(onLeave[0].yourBookings).toBe(1);
  });

  it("returns the same groups from the combined endpoint", async () => {
    await takeBreak(await makeBarber("Bilal"), "12:00", "12:30");

    const result = await getAllRecommendations(customerId);

    expect(names(result.barberGroups.onBreak)).toEqual(["Bilal"]);
    expect(names(result.barbers)).toEqual(["Bilal"]);
  });
});
