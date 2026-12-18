// Seeds customers with different booking histories so the no-show risk score
// (P4-38) can be checked on the barber dashboard.
//
//   node scripts/seedNoShowHistory.js <barberProfileId>           add them
//   node scripts/seedNoShowHistory.js <barberProfileId> --clean   remove them
//
// Writes to the database in MONGO_URI. Use a test database. The customers have
// no usable password (they cannot log in) and their emails end in @trimly.test.
import { pathToFileURL } from "url";
import mongoose from "mongoose";
import User from "../model/userModel.js";
import Booking from "../model/bookingModel.js";
import Status from "../model/statusModel.js";
import BarberProfile from "../model/barberProfileModel.js";
import { karachiToday } from "../services/customer/slotDensityService.js";

export const RISK_SEED_SERVICE = "Risk seed";
const DAY_MS = 24 * 60 * 60 * 1000;

// outcomes: oldest first. COMPLETED / NO_SHOW / LATE_CANCEL. `recent` puts the
// last outcome 5 days ago, the others 40+ days ago.
export const RISK_PROFILES = [
  { key: "reliable", name: "Reliable Rida", outcomes: Array(10).fill("COMPLETED"), expectLevel: "LOW" },
  { key: "occasional", name: "Occasional Omar", outcomes: [...Array(7).fill("COMPLETED"), "NO_SHOW", "NO_SHOW"], expectLevel: "MEDIUM" },
  { key: "risky", name: "Risky Raza", outcomes: ["COMPLETED", "COMPLETED", "COMPLETED", "LATE_CANCEL", "NO_SHOW", "NO_SHOW", "NO_SHOW", "NO_SHOW"], expectLevel: "HIGH" },
  { key: "new", name: "Brand New Bilal", outcomes: [], expectLevel: "LOW" },
];

const emailOf = (key) => `risk-seed-${key}@trimly.test`;

export const clearRiskSeed = async (barberUserId) => {
  const users = await User.find({ email: /^risk-seed-.*@trimly\.test$/ }).select("_id").lean();
  const ids = users.map((u) => u._id);
  await Booking.deleteMany({ barberId: barberUserId, customerId: { $in: ids }, "services.name": RISK_SEED_SERVICE });
  await User.collection.deleteMany({ _id: { $in: ids } });
};

// Returns { key: customerId } so callers can look the customers up.
export const seedNoShowHistory = async (barberProfileId) => {
  const barber = await BarberProfile.findById(barberProfileId).lean();
  if (!barber) throw new Error("Barber profile not found");
  const statuses = Object.fromEntries(
    (await Status.find({ type: "BOOKING", name: { $in: ["COMPLETED", "NO_SHOW", "CANCELLED"] } }).lean()).map((s) => [s.name, s._id]),
  );
  if (Object.keys(statuses).length < 3) throw new Error("Statuses are not seeded (run seedStatuses.js)");

  await clearRiskSeed(barber.userId);
  const today = karachiToday();
  const customers = {};
  let phone = 3000000;

  for (const profile of RISK_PROFILES) {
    const customer = new mongoose.Types.ObjectId();
    customers[profile.key] = customer;
    await User.collection.insertOne({
      _id: customer, name: profile.name, email: emailOf(profile.key),
      phone: `0${phone++}0000`.slice(0, 11).padEnd(11, "0"),
      password: "!", roles: ["CUSTOMER"], loyaltyPoints: 0, deletedAt: null,
      createdAt: new Date(), updatedAt: new Date(),
    });

    const last = profile.outcomes.length - 1;
    const rows = profile.outcomes.map((outcome, i) => {
      const daysAgo = i === last ? 5 : 40 + (last - i) * 7;
      const cancelled = outcome === "LATE_CANCEL";
      return {
        customerId: customer, barberId: barber.userId, branchId: barber.currentBranchId,
        statusId: statuses[cancelled ? "CANCELLED" : outcome],
        bookingDate: new Date(today.getTime() - daysAgo * DAY_MS),
        startTime: "11:00", endTime: "11:30",
        services: [{ name: RISK_SEED_SERVICE, price: 500, durationMinutes: 30 }],
        totalAmount: 500, depositAmount: 150, isActive: false,
        ...(cancelled && { cancelReason: "LATE_CANCEL: seeded" }),
      };
    });
    if (rows.length) await Booking.insertMany(rows);
  }
  return customers;
};

const main = async () => {
  const [barberProfileId, flag] = process.argv.slice(2);
  if (!mongoose.isValidObjectId(barberProfileId)) {
    throw new Error("Usage: node scripts/seedNoShowHistory.js <barberProfileId> [--clean]");
  }
  await import("../config/env.js");
  await mongoose.connect(process.env.MONGO_URI);
  const barber = await BarberProfile.findById(barberProfileId).lean();
  if (!barber) throw new Error("Barber profile not found");
  if (flag === "--clean") {
    await clearRiskSeed(barber.userId);
    console.log("Removed the seeded customers and their bookings");
  } else {
    await seedNoShowHistory(barberProfileId);
    console.log(`Added ${RISK_PROFILES.length} customers: ${RISK_PROFILES.map((p) => `${p.name} (${p.expectLevel})`).join(", ")}`);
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
