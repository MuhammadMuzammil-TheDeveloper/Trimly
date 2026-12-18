/**
 * Trimly – development database seeder
 *
 * SAFETY RULES (enforced in code):
 *  - Only ever writes to the database named exactly "trimly_dev".
 *  - The database name in MONGO_URI is checked BEFORE connecting, and the
 *    live connection's database name is checked again AFTER connecting.
 *  - Never drops, deletes or overwrites collections. Only inserts / $set / $addToSet.
 *  - Never prints the connection string or credentials.
 *  - Idempotent: safe to run repeatedly (upserts keyed on natural unique keys).
 *
 * Run from the backend folder:  npm run seed
 */

import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { setServers } from "dns";
import path from "node:path";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

import { ROLES } from "../config/role.js";
import User from "../model/userModel.js";
import Branch from "../model/branchModel.js";
import Category from "../model/categoryModel.js";
import Service from "../model/serviceModel.js";
import BarberProfile from "../model/barberProfileModel.js";
import BarberSchedule from "../model/barberScheduleModel.js";

// Load .env from Trimly root directory
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
});

if (!process.env.MONGO_URI) {
  throw new Error("MONGO_URI missing in Trimly/.env");
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const REQUIRED_DB_NAME = "trimly_dev";
const DEMO_PASSWORD = "Trimly@123";
const BCRYPT_ROUNDS = 10; // same as registerService.js
const RESET_DEMO_PASSWORDS = process.env.SEED_RESET_DEMO_PASSWORDS === "true";

const DEMO_USERS = [
  {
    key: "customer",
    name: "Hamza Ali Siddiqui",
    email: "customer@trimly.com",
    phone: "03001000001",
    roles: [ROLES.CUSTOMER],
  },
  {
    key: "owner",
    name: "Imran Qureshi",
    email: "owner@trimly.com",
    phone: "03001000002",
    roles: [ROLES.SALON_OWNER],
    cnic: "42101-0000001-1", // clearly fictional, valid format
  },
  {
    key: "barber1",
    name: "Bilal Ahmed",
    email: "barber@trimly.com",
    phone: "03001000003",
    roles: [ROLES.BARBER],
  },
  {
    key: "barber2",
    name: "Usman Tariq",
    email: "barber2@trimly.com",
    phone: "03001000004",
    roles: [ROLES.BARBER],
  },
  {
    key: "barber3",
    name: "Faizan Malik",
    email: "barber3@trimly.com",
    phone: "03001000005",
    roles: [ROLES.BARBER],
  },
];

// GeoJSON order is [longitude, latitude]
const BRANCHES = [
  {
    name: "Trimly Gulshan-e-Iqbal",
    address: "Shop 7, Main University Road, Block 13-D, Gulshan-e-Iqbal",
    area: "Gulshan-e-Iqbal",
    coordinates: [67.093, 24.9215],
    priceFactor: 1,
    barberKey: "barber1",
    barberBio:
      "Senior barber with 8 years of experience in classic cuts and fades.",
    barberSpecialties: ["Fades", "Classic Haircut", "Beard Styling"],
  },
  {
    name: "Trimly North Nazimabad",
    address: "Shop 12, Hyderi Market Road, Block B, North Nazimabad",
    area: "North Nazimabad",
    coordinates: [67.04, 24.9333],
    priceFactor: 0.9,
    barberKey: "barber2",
    barberBio: "Specialist in modern styling and hair spa treatments.",
    barberSpecialties: ["Hair Styling", "Hair Spa"],
  },
  {
    name: "Trimly DHA Phase 6",
    address: "Shop 5, Khayaban-e-Shamsheer, Phase 6, DHA Karachi",
    area: "DHA Karachi",
    coordinates: [67.065, 24.804],
    priceFactor: 1.5,
    barberKey: "barber3",
    barberBio: "Premium grooming expert: haircuts, beard design and spa.",
    barberSpecialties: ["Premium Grooming", "Haircut and Beard"],
  },
];

const CATEGORIES = [
  { name: "Haircuts", description: "Classic and modern men's haircuts" },
  { name: "Beard & Grooming", description: "Beard trims and shaping" },
  { name: "Hair Treatments", description: "Spa and hair care treatments" },
];

// Base prices are in PKR (Gulshan-e-Iqbal); other branches apply priceFactor.
const SERVICES = [
  {
    name: "Classic Haircut",
    category: "Haircuts",
    description: "Scissor or clipper cut with neck cleanup and wash.",
    basePrice: 800,
    durationMinutes: 30,
  },
  {
    name: "Hair Styling",
    category: "Haircuts",
    description: "Blow-dry and styling with premium products.",
    basePrice: 1000,
    durationMinutes: 40,
  },
  {
    name: "Haircut and Beard",
    category: "Haircuts",
    description: "Complete haircut with beard trim and shaping.",
    basePrice: 1300,
    durationMinutes: 50,
  },
  {
    name: "Beard Trim",
    category: "Beard & Grooming",
    description: "Beard trim, line-up and finishing.",
    basePrice: 500,
    durationMinutes: 20,
  },
  {
    name: "Hair Spa",
    category: "Hair Treatments",
    description: "Deep conditioning spa with scalp massage.",
    basePrice: 2500,
    durationMinutes: 60,
  },
];

// Weekly schedule template (exact enum values from barberScheduleModel.js)
const WEEK = [
  { dayOfWeek: "MONDAY", startTime: "10:00", endTime: "20:00", breakStart: "14:00", breakEnd: "15:00", isWorkingDay: true },
  { dayOfWeek: "TUESDAY", startTime: "10:00", endTime: "20:00", breakStart: "14:00", breakEnd: "15:00", isWorkingDay: true },
  { dayOfWeek: "WEDNESDAY", startTime: "10:00", endTime: "20:00", breakStart: "14:00", breakEnd: "15:00", isWorkingDay: true },
  { dayOfWeek: "THURSDAY", startTime: "10:00", endTime: "20:00", breakStart: "14:00", breakEnd: "15:00", isWorkingDay: true },
  { dayOfWeek: "FRIDAY", startTime: "10:00", endTime: "20:00", breakStart: "13:00", breakEnd: "14:30", isWorkingDay: true },
  { dayOfWeek: "SATURDAY", startTime: "10:00", endTime: "20:00", breakStart: "14:00", breakEnd: "15:00", isWorkingDay: true },
  // Day off: schema requires start/end times, so they are filled but isWorkingDay=false
  { dayOfWeek: "SUNDAY", startTime: "10:00", endTime: "18:00", breakStart: null, breakEnd: null, isWorkingDay: false },
];

// ---------------------------------------------------------------------------
// Logging helpers
// ---------------------------------------------------------------------------
const stats = {};
const track = (label, kind) => {
  stats[label] ??= { created: 0, updated: 0, skipped: 0 };
  stats[label][kind] += 1;
};
const log = (kind, label, detail) => {
  const icon = { created: "＋", updated: "↻", skipped: "·" }[kind];
  console.log(`  ${icon} ${kind.padEnd(7)} ${label}: ${detail}`);
  track(label, kind);
};

const redact = (text) => {
  let out = String(text ?? "");
  const uri = process.env.MONGO_URI;
  if (uri) out = out.split(uri).join("[redacted]");
  return out;
};

// ---------------------------------------------------------------------------
// Safety checks
// ---------------------------------------------------------------------------
function getDbNameFromUri(uri) {
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function assertSafeTargetBeforeConnect() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    throw new Error(
      "MONGO_URI is not set. Add it to your .env file (database must be trimly_dev).",
    );
  }
  const dbName = getDbNameFromUri(uri);
  if (dbName !== REQUIRED_DB_NAME) {
    throw new Error(
      `SAFETY STOP: MONGO_URI points to database "${dbName || "(none)"}", ` +
        `but seeding is only allowed on "${REQUIRED_DB_NAME}". ` +
        `Nothing was connected or written.`,
    );
  }
}

function assertSafeTargetAfterConnect() {
  const actual = mongoose.connection.name;
  if (actual !== REQUIRED_DB_NAME) {
    throw new Error(
      `SAFETY STOP: connected database is "${actual}", expected "${REQUIRED_DB_NAME}". No data was written.`,
    );
  }
}

async function connect() {
  assertSafeTargetBeforeConnect();

  // Same DNS workaround as config database connection file
  try {
    setServers(["8.8.8.8", "1.1.1.1"]);
  } catch {
    /* ignore – fall back to system DNS */
  }

  // Do not auto-build indexes on connect; we create them explicitly after the
  // database name has been verified.
  mongoose.set("autoIndex", false);
  await mongoose.connect(process.env.MONGO_URI);

  assertSafeTargetAfterConnect();
  console.log(`✅ Connected to database: ${mongoose.connection.name}`);
}

// ---------------------------------------------------------------------------
// Generic upsert (never deletes). `data` fields are kept in sync with the seed;
// `insertOnly` fields are written once and never touched again.
// ---------------------------------------------------------------------------
async function upsertDoc(Model, label, filter, data, insertOnly = {}, describe) {
  const detail = describe || Object.values(filter).filter((v) => typeof v === "string").join(" / ");
  const existing = await Model.findOne(filter).lean();

  if (!existing) {
    const doc = await Model.create({ ...filter, ...data, ...insertOnly });
    log("created", label, detail);
    return doc;
  }

  const changes = {};
  for (const [key, value] of Object.entries(data)) {
    if (JSON.stringify(existing[key]) !== JSON.stringify(value)) {
      changes[key] = value;
    }
  }

  if (Object.keys(changes).length === 0) {
    log("skipped", label, `${detail} (already up to date)`);
    return existing;
  }

  await Model.updateOne({ _id: existing._id }, { $set: changes }, { runValidators: true });
  log("updated", label, `${detail} (${Object.keys(changes).join(", ")})`);
  return { ...existing, ...changes };
}

// ---------------------------------------------------------------------------
// Seeders
// ---------------------------------------------------------------------------
async function seedUsers() {
  console.log("\n👤 Users");
  const users = {};
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, BCRYPT_ROUNDS);

  for (const u of DEMO_USERS) {
    const existing = await User.findOne({ email: u.email }).select("+password");

    const phoneOwner = await User.findOne({ phone: u.phone }).select("email");
    if (phoneOwner && phoneOwner.email !== u.email) {
      throw new Error(
        `Phone ${u.phone} is already used by another user (${phoneOwner.email}). ` +
          `Change the phone for ${u.email} in DEMO_USERS.`,
      );
    }

    if (!existing) {
      const doc = new User({
        name: u.name,
        email: u.email,
        phone: u.phone,
        password: passwordHash,
        roles: u.roles,
        cnic: u.cnic,
        isVerified: true,
      });
      await doc.save();
      users[u.key] = doc;
      log("created", "User", `${u.email} [${u.roles.join(",")}]`);
      continue;
    }

    const set = {};
    if (existing.isVerified !== true) set.isVerified = true;
    if (existing.deletedAt !== null) set.deletedAt = null;
    if (u.cnic && !existing.cnic) set.cnic = u.cnic;

    const passwordMatches = await bcrypt.compare(DEMO_PASSWORD, existing.password);
    if (!passwordMatches) {
      if (RESET_DEMO_PASSWORDS) {
        set.password = passwordHash;
      } else {
        console.warn(
          `  ⚠ ${u.email} exists with a different password. Kept as is. ` +
            `Set SEED_RESET_DEMO_PASSWORDS=true to reset it to the demo password.`,
        );
      }
    }

    const update = {};
    if (Object.keys(set).length) update.$set = set;
    const missingRoles = u.roles.filter((r) => !existing.roles.includes(r));
    if (missingRoles.length) update.$addToSet = { roles: { $each: missingRoles } };

    if (Object.keys(update).length) {
      await User.updateOne({ _id: existing._id }, update, { runValidators: true });
      log("updated", "User", `${u.email} (${[...Object.keys(set), ...(missingRoles.length ? ["roles"] : [])].join(", ")})`);
    } else {
      log("skipped", "User", `${u.email} (already up to date)`);
    }
    users[u.key] = existing;
  }
  return users;
}

function assertKarachiCoordinates([lng, lat], name) {
  const ok = lng >= 66.8 && lng <= 67.4 && lat >= 24.7 && lat <= 25.2;
  if (!ok) {
    throw new Error(
      `Coordinates for "${name}" look wrong ([${lng}, ${lat}]). ` +
        `GeoJSON must be [longitude, latitude]; Karachi is about [67.0, 24.9].`,
    );
  }
}

async function seedBranchData(users) {
  const owner = users.owner;
  if (!owner.roles.includes(ROLES.SALON_OWNER)) {
    throw new Error("Owner user does not have the SALON_OWNER role.");
  }

  for (const b of BRANCHES) {
    console.log(`\n🏢 ${b.name}`);
    assertKarachiCoordinates(b.coordinates, b.name);

    const branch = await upsertDoc(
      Branch,
      "Branch",
      { ownerId: owner._id, name: b.name },
      {
        address: b.address,
        area: b.area,
        city: "Karachi",
        location: { type: "Point", coordinates: b.coordinates },
        isOpen: true,
        approvalStatus: "APPROVED", // demo salons skip the application review
        deletedAt: null,
      },
      {},
      b.name,
    );

    // Categories
    const categoryByName = {};
    for (const c of CATEGORIES) {
      categoryByName[c.name] = await upsertDoc(
        Category,
        "Category",
        { branchId: branch._id, name: c.name },
        { description: c.description, isActive: true, deletedAt: null },
        {},
        `${c.name} @ ${b.area}`,
      );
    }

    // Services
    for (const s of SERVICES) {
      const price = Math.round((s.basePrice * b.priceFactor) / 50) * 50;
      await upsertDoc(
        Service,
        "Service",
        { branchId: branch._id, name: s.name },
        {
          categoryId: categoryByName[s.category]._id,
          description: s.description,
          price,
          durationMinutes: s.durationMinutes,
          isActive: true,
          deletedAt: null,
        },
        {},
        `${s.name} (PKR ${price}, ${s.durationMinutes} min) @ ${b.area}`,
      );
    }

    // Barber profile
    const barberUser = users[b.barberKey];
    if (!barberUser.roles.includes(ROLES.BARBER)) {
      throw new Error(`${barberUser.email} does not have the BARBER role.`);
    }
    const profile = await upsertDoc(
      BarberProfile,
      "BarberProfile",
      { userId: barberUser._id },
      { deletedAt: null },
      {
        currentBranchId: branch._id,
        bio: b.barberBio,
        specialties: b.barberSpecialties,
        isAvailable: true,
        employmentHistory: [
          {
            branchId: branch._id,
            joinedAt: new Date(),
            leftAt: null,
            reason: "Initial assignment (seed data)",
          },
        ],
      },
      `${barberUser.email} -> ${b.area}`,
    );

    // Weekly schedule (content written once, so later edits via the app are preserved)
    for (const day of WEEK) {
      const { dayOfWeek, ...rest } = day;
      await upsertDoc(
        BarberSchedule,
        "BarberSchedule",
        { barberProfileId: profile._id, dayOfWeek },
        { deletedAt: null },
        rest,
        `${barberUser.email} ${dayOfWeek}`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
async function main() {
  await connect();

  // Create declared indexes (non-destructive) so unique constraints protect against duplicates.
  for (const Model of [User, Branch, Category, Service, BarberProfile, BarberSchedule]) {
    await Model.createIndexes();
  }

  const users = await seedUsers();
  await seedBranchData(users);

  console.log("\n📊 Summary");
  console.table(stats);

  console.log("\nLeft unseeded on purpose: Status, Booking, Payment, Refund, Review,");
  console.log("Favorite, Conversation, Message, AiHairstyleRequest, AuthToken,");
  console.log("BarberLeave, ScheduleUpdateRequest. See seed/README.md for why.");
  console.log("\n🔑 Demo logins (password for all): " + DEMO_PASSWORD);
  console.log("   customer@trimly.com | barber@trimly.com | owner@trimly.com");
}

main()
  .catch((error) => {
    console.error(`\n❌ Seed failed: ${redact(error.message)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("\n🔌 MongoDB connection closed.");
    }
  });
