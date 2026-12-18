// Seeds past bookings so smart slot suggestions (P4-37) have data to read.
//
//   node scripts/seedBookingDensity.js <barberProfileId>           add 6 weeks
//   node scripts/seedBookingDensity.js <barberProfileId> --clean   remove them
//
// Writes to the database in MONGO_URI. Use a test database: these rows also
// count in statistics, recommendations and the customer's past bookings.
import { pathToFileURL } from "url";
import mongoose from "mongoose";
import User from "../model/userModel.js";
import Booking from "../model/bookingModel.js";
import Status from "../model/statusModel.js";
import BarberProfile from "../model/barberProfileModel.js";
import BarberSchedule from "../model/barberScheduleModel.js";
import { karachiToday } from "../services/customer/slotDensityService.js";

export const SEED_SERVICE_NAME = "Density seed";
export const SEED_WEEKS = 6;

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};
const toTime = (m) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const clearSeededBookings = async (barberUserId) =>
  Booking.deleteMany({ barberId: barberUserId, "services.name": SEED_SERVICE_NAME });

// Pattern per working day: the last 2 hours are busy (5 of 6 weeks), the middle
// hour is moderate (3 of 6) and the first hour is quiet (1 of 6).
export const seedBookingDensity = async (barberProfileId) => {
  const barber = await BarberProfile.findById(barberProfileId).lean();
  if (!barber) throw new Error("Barber profile not found");
  const customer = await User.findOne({ roles: "CUSTOMER", deletedAt: null }).lean();
  if (!customer) throw new Error("No customer user found");
  const completed = await Status.findOne({ name: "COMPLETED", type: "BOOKING" }).lean();
  if (!completed) throw new Error("Statuses are not seeded (run seedStatuses.js)");
  const schedules = await BarberSchedule.find({ barberProfileId }).lean();
  const byDay = new Map(
    schedules.filter((s) => s.isWorkingDay !== false).map((s) => [s.dayOfWeek, s]),
  );
  if (!byDay.size) throw new Error("Barber has no working days");

  await clearSeededBookings(barber.userId);

  const today = karachiToday();
  const rows = [];
  for (let ago = 1; ago <= SEED_WEEKS * 7; ago += 1) {
    const date = new Date(today.getTime() - ago * DAY_MS);
    const schedule = byDay.get(DAYS[date.getUTCDay()]);
    if (!schedule) continue;
    const week = Math.ceil(ago / 7); // 1 = the most recent week
    const open = toMinutes(schedule.startTime);
    const close = toMinutes(schedule.endTime);
    const middle = open + Math.floor((close - open) / 60 / 2) * 60;

    const starts = [];
    if (week <= 5) for (let m = close - 120; m < close; m += 30) starts.push(m);
    if (week % 2 === 0) starts.push(middle, middle + 30);
    if (week === SEED_WEEKS) starts.push(open, open + 30);

    for (const start of new Set(starts)) {
      if (start < open || start + 30 > close) continue;
      rows.push({
        customerId: customer._id,
        barberId: barber.userId,
        branchId: barber.currentBranchId,
        statusId: completed._id,
        bookingDate: date,
        startTime: toTime(start),
        endTime: toTime(start + 30),
        services: [{ name: SEED_SERVICE_NAME, price: 500, durationMinutes: 30 }],
        totalAmount: 500,
        depositAmount: 150,
        isActive: false,
      });
    }
  }
  await Booking.insertMany(rows);
  return rows.length;
};

const main = async () => {
  const [barberProfileId, flag] = process.argv.slice(2);
  if (!mongoose.isValidObjectId(barberProfileId)) {
    throw new Error("Usage: node scripts/seedBookingDensity.js <barberProfileId> [--clean]");
  }
  await import("../config/env.js");
  await mongoose.connect(process.env.MONGO_URI);
  if (flag === "--clean") {
    const barber = await BarberProfile.findById(barberProfileId).lean();
    if (!barber) throw new Error("Barber profile not found");
    const { deletedCount } = await clearSeededBookings(barber.userId);
    console.log(`Removed ${deletedCount} seeded bookings`);
  } else {
    console.log(`Added ${await seedBookingDensity(barberProfileId)} past bookings`);
  }
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
