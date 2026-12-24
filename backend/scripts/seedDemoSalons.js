// Seeds demo data so the apps can be tested with a realistic marketplace:
// 12 APPROVED salons across 6 Karachi areas, each with an owner, 2 barbers (with weekly
// schedules), 5 services in 2 categories, opening hours, and completed bookings with customer
// reviews. Salon and barber ratings are calculated from those reviews, so the numbers match.
//
//   node scripts/seedDemoSalons.js            create (safe to repeat; existing demo salons are skipped)
//   node scripts/seedDemoSalons.js --remove   delete everything this script created
//
// Everything is fake. Demo users have emails ending in @trimly-demo.com, which is how
// --remove finds them. Demo password for every demo account: DemoPass@123
// These salons are APPROVED, so real customers using the same database WILL see them.
import "../config/env.js";
import { setServers } from "dns";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import User from "../model/userModel.js";
import Branch from "../model/branchModel.js";
import Category from "../model/categoryModel.js";
import Service from "../model/serviceModel.js";
import BarberProfile from "../model/barberProfileModel.js";
import BarberSchedule from "../model/barberScheduleModel.js";
import Booking from "../model/bookingModel.js";
import Review from "../model/reviewModel.js";
import Status from "../model/statusModel.js";
import { SENTIMENTS } from "../config/sentiment.js";

setServers(["8.8.8.8", "1.1.1.1"]);

const PASSWORD = "DemoPass@123";
const DOMAIN = "@trimly-demo.com";
const DAY = 86400e3;
const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

// [area, [lng, lat] centre]
const AREAS = {
  "North Nazimabad": [67.0399, 24.9347],
  Ziauddin: [67.0462, 24.9138],
  "Gulshan-e-Iqbal": [67.0925, 24.9215],
  Korangi: [67.1285, 24.8387],
  DHA: [67.0645, 24.8001],
  Johar: [67.1317, 24.9187],
};

// name, area, type, price level (1 budget .. 3 premium), rating bias (-1..+1)
const SALONS = [
  ["Zeeshan Hair Studio", "North Nazimabad", "MEN", 2, 0.4],
  ["Glamour Touch Salon", "North Nazimabad", "WOMEN", 2, 0.2],
  ["Ziauddin Gents Parlour", "Ziauddin", "MEN", 1, 0.0],
  ["Pearl Beauty Lounge", "Ziauddin", "WOMEN", 2, 0.5],
  ["The Royal Cut", "Gulshan-e-Iqbal", "MEN", 2, 0.3],
  ["Nazakat Unisex Salon", "Gulshan-e-Iqbal", "UNISEX", 2, -0.2],
  ["Korangi Style Point", "Korangi", "MEN", 1, -0.4],
  ["Madiha Bridal & Beauty", "Korangi", "WOMEN", 1, 0.1],
  ["Elite Grooming DHA", "DHA", "MEN", 3, 0.6],
  ["Luxe Salon & Spa", "DHA", "UNISEX", 3, 0.5],
  ["Johar Hair Hub", "Johar", "UNISEX", 1, 0.0],
  ["Smart Cuts Johar", "Johar", "MEN", 2, -0.1],
];

const MALE = ["Ali", "Hamza", "Usman", "Bilal", "Faisal", "Imran", "Kamran", "Nadeem", "Salman", "Waqas", "Adeel", "Danish", "Farhan", "Junaid", "Rizwan", "Shahid", "Talha", "Yasir", "Zubair", "Asad", "Haris", "Owais", "Sohail", "Tariq"];
const FEMALE = ["Ayesha", "Sana", "Hina", "Maria", "Nida", "Sadia", "Farah", "Iqra", "Mehwish", "Rabia"];
const LAST = ["Khan", "Ahmed", "Siddiqui", "Qureshi", "Ansari", "Memon", "Baig", "Sheikh", "Malik", "Raza"];

// Services per type: [category, name, base price, minutes, description]
const MEN_SERVICES = [
  ["Hair", "Classic Haircut", 600, 30, "Clean classic cut with wash and styling."],
  ["Hair", "Fade & Style", 800, 40, "Skin or taper fade finished with styling."],
  ["Beard", "Beard Trim & Shape", 400, 20, "Beard trimmed and shaped with a hot towel finish."],
  ["Hair", "Haircut + Beard Combo", 1000, 50, "Haircut and beard grooming together."],
  ["Skin", "Facial & Clean-up", 1500, 45, "Deep cleansing facial for fresh skin."],
];
const WOMEN_SERVICES = [
  ["Hair", "Haircut & Blow Dry", 1500, 45, "Trim or new cut finished with a blow dry."],
  ["Hair", "Hair Colour (Global)", 4500, 120, "Full colour with a premium colour range."],
  ["Skin", "Facial (Deep Cleanse)", 2500, 60, "Deep cleansing facial with mask."],
  ["Beauty", "Threading & Waxing", 900, 30, "Eyebrow, upper lip and full waxing options."],
  ["Beauty", "Manicure & Pedicure", 2200, 70, "Complete hand and foot care."],
];
const UNISEX_SERVICES = [
  ["Hair", "Haircut", 900, 35, "Any style haircut with wash."],
  ["Hair", "Hair Spa Treatment", 2500, 60, "Nourishing hair spa for dry and damaged hair."],
  ["Beard", "Beard Trim", 450, 20, "Quick beard trim and line-up."],
  ["Skin", "Facial", 2000, 50, "Refreshing facial for all skin types."],
  ["Hair", "Hair Colour / Highlights", 4000, 100, "Colour or highlights by a senior stylist."],
];

const COMMENTS = {
  5: ["Excellent service, very professional.", "Best haircut I have had in years!", "Clean salon and great staff. Highly recommended.", "On time and exactly what I asked for."],
  4: ["Good work, will visit again.", "Nice experience, slightly busy.", "Very good cut, fair price."],
  3: ["Okay service, nothing special.", "Average. Waiting time was a bit long."],
  2: ["Not satisfied with the finish."],
};

// Deterministic pseudo-random so repeated runs look the same.
let seed = 20261219;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const pad = (n, len) => String(n).padStart(len, "0");
const hhmm = (mins) => `${pad(Math.floor(mins / 60), 2)}:${pad(mins % 60, 2)}`;

const HOURS = DAYS.map((dayOfWeek) =>
  dayOfWeek === "SUNDAY"
    ? { dayOfWeek, openTime: "12:00", closeTime: "20:00", isClosed: false }
    : { dayOfWeek, openTime: "10:00", closeTime: "21:00", isClosed: false },
);

const remove = async () => {
  const users = await User.find({ email: new RegExp(`${DOMAIN.replace(".", "\\.")}$`) }).select("_id");
  const ids = users.map((u) => u._id);
  const branchIds = (await Branch.find({ ownerId: { $in: ids } }).select("_id")).map((b) => b._id);
  const profiles = await BarberProfile.find({ userId: { $in: ids } }).select("_id");
  const r = await Review.deleteMany({ branchId: { $in: branchIds } });
  const bk = await Booking.deleteMany({ branchId: { $in: branchIds } });
  await BarberSchedule.deleteMany({ barberProfileId: { $in: profiles.map((p) => p._id) } });
  await BarberProfile.deleteMany({ userId: { $in: ids } });
  await Service.deleteMany({ branchId: { $in: branchIds } });
  await Category.deleteMany({ branchId: { $in: branchIds } });
  const b = await Branch.deleteMany({ _id: { $in: branchIds } });
  const u = await User.deleteMany({ _id: { $in: ids } });
  console.log(`Removed ${b.deletedCount} salons, ${u.deletedCount} users, ${bk.deletedCount} bookings, ${r.deletedCount} reviews.`);
};

const create = async () => {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const completed =
    (await Status.findOne({ name: "COMPLETED", type: "BOOKING" })) ||
    (await Status.create({ name: "COMPLETED", type: "BOOKING", description: "Service finished" }));

  let userNo = 0;
  const newUser = async (name, key, roles, extra = {}) => {
    userNo++;
    const email = `${key}${DOMAIN}`;
    const existing = await User.findOne({ email });
    if (existing) return existing;
    return User.create({
      name, email, phone: `0392${pad(userNo, 7)}`, password: hash, roles, isVerified: true, deletedAt: null, ...extra,
    });
  };

  // A fixed group of demo customers who write the reviews.
  const customers = [];
  for (let i = 1; i <= 8; i++) {
    customers.push(await newUser(`${pick(i % 2 ? MALE : FEMALE)} ${pick(LAST)}`, `demo-customer-${i}`, ["CUSTOMER"]));
  }

  let salonNo = 0;
  let created = 0;
  for (const [name, area, type, level, bias] of SALONS) {
    salonNo++;
    const key = `demo-owner-${salonNo}`;
    const exists = await Branch.findOne({ name, area, deletedAt: null, ownerId: (await User.findOne({ email: `${key}${DOMAIN}` }))?._id });
    if (exists) continue;

    const ownerName = `${pick(type === "WOMEN" ? FEMALE : MALE)} ${pick(LAST)}`;
    const owner = await newUser(ownerName, key, ["SALON_OWNER"], {
      cnic: `42101-80${pad(salonNo, 5)}-${salonNo % 10}`,
      salonApproval: { status: "APPROVED" },
    });

    const [lng0, lat0] = AREAS[area];
    const openedAt = new Date(Date.now() - (60 + salonNo * 9) * DAY);
    const branch = await Branch.create({
      ownerId: owner._id, name, address: `Plot ${salonNo * 7}, Block ${String.fromCharCode(65 + (salonNo % 8))}, ${area}`,
      area, city: "Karachi", businessPhone: `021${pad(34000000 + salonNo * 1311, 8)}`, salonType: type,
      description: `${name} offers professional grooming in ${area}, Karachi, with experienced barbers and a clean, relaxing space.`,
      amenities: ["Air conditioning", "WiFi", "Parking", ...(level >= 2 ? ["Tea / coffee", "Online payments"] : [])],
      location: { type: "Point", coordinates: [lng0 + (rnd() - 0.5) * 0.01, lat0 + (rnd() - 0.5) * 0.01] },
      openingHours: HOURS, policy: {},
      isOpen: true, approvalStatus: "APPROVED", revision: 1,
      submittedAt: new Date(openedAt.getTime() - DAY), submittedRevision: 1,
      reviewedAt: openedAt, rejectionReason: null,
      avgRating: 0, ratingCount: 0, deletedAt: null,
    });

    // Services: 2-3 categories, 5 services, prices scaled by the salon's price level.
    const list = type === "WOMEN" ? WOMEN_SERVICES : type === "UNISEX" ? UNISEX_SERVICES : MEN_SERVICES;
    const scale = [0.8, 1, 1.5][level - 1];
    const categories = {};
    const services = [];
    for (const [cat, sName, price, minutes, description] of list) {
      if (!categories[cat]) {
        categories[cat] = await Category.create({ branchId: branch._id, name: cat, description: `${cat} services`, isActive: true, deletedAt: null });
      }
      services.push(await Service.create({
        branchId: branch._id, categoryId: categories[cat]._id, name: sName, description,
        price: Math.round((price * scale) / 50) * 50, durationMinutes: minutes, isActive: true, deletedAt: null,
      }));
    }

    // Two barbers with Mon-Sat schedules (Sunday off for one of them).
    const barbers = [];
    for (let b = 1; b <= 2; b++) {
      const bName = `${pick(type === "WOMEN" ? FEMALE : MALE)} ${pick(LAST)}`;
      const user = await newUser(bName, `demo-barber-${salonNo}-${b}`, ["BARBER"]);
      const profile = await BarberProfile.create({
        userId: user._id, currentBranchId: branch._id,
        employmentHistory: [{ branchId: branch._id, joinedAt: openedAt, leftAt: null, reason: null }],
        bio: `${b === 1 ? "Senior" : "Skilled"} stylist with ${3 + salonNo % 6 + b} years of experience at ${name}.`,
        specialties: list.slice(b - 1, b + 2).map((s) => s[1]),
        isAvailable: true, avgRating: 0, ratingCount: 0, deletedAt: null,
      });
      for (const day of DAYS) {
        const off = day === "SUNDAY" && b === 2;
        await BarberSchedule.create({
          barberProfileId: profile._id, dayOfWeek: day, startTime: "10:00", endTime: day === "SUNDAY" ? "19:00" : "20:00",
          breakStart: "14:00", breakEnd: "15:00", isWorkingDay: !off, deletedAt: null,
        });
      }
      barbers.push({ user, profile, sum: 0, count: 0 });
    }

    // Completed bookings in the past, each with a review. Ratings follow the salon's bias.
    let branchSum = 0;
    let branchCount = 0;
    const slots = new Set();
    for (let i = 0; i < 7; i++) {
      const barber = barbers[i % 2];
      const daysAgo = 2 + Math.floor(rnd() * 55);
      const date = new Date(Date.now() - daysAgo * DAY);
      date.setUTCHours(0, 0, 0, 0);
      const startMin = (10 + Math.floor(rnd() * 8)) * 60 + (rnd() < 0.5 ? 0 : 30);
      const slotKey = `${barber.user._id}-${date.getTime()}-${startMin}`;
      if (slots.has(slotKey)) continue;
      slots.add(slotKey);

      const chosen = [pick(services), ...(rnd() < 0.4 ? [pick(services)] : [])].filter((s, idx, a) => a.indexOf(s) === idx);
      const minutes = chosen.reduce((sum, s) => sum + s.durationMinutes, 0);
      const total = chosen.reduce((sum, s) => sum + s.price, 0);
      const customer = customers[(salonNo + i) % customers.length];
      const roll = rnd() + bias * 0.25;
      const rating = roll > 0.75 ? 5 : roll > 0.45 ? 4 : roll > 0.2 ? 3 : 2;
      const actualStart = new Date(date.getTime() + (startMin + 2) * 60e3);
      const booking = await Booking.create({
        appointmentCode: `DM${pad(salonNo, 2)}${pad(i + 1, 2)}${String.fromCharCode(65 + (customer._id.toString().charCodeAt(23) % 26))}${pad(Math.floor(rnd() * 900) + 100, 3)}`,
        customerId: customer._id, barberId: barber.user._id, branchId: branch._id, statusId: completed._id,
        bookingDate: date, startTime: hhmm(startMin), endTime: hhmm(startMin + minutes),
        actualStartTime: actualStart, actualEndTime: new Date(actualStart.getTime() + minutes * 60e3), customerPresent: true,
        services: chosen.map((s) => ({ serviceId: s._id, name: s.name, price: s.price, durationMinutes: s.durationMinutes })),
        totalAmount: total, depositAmount: Math.round(total * 0.3), isActive: true, deletedAt: null,
        createdAt: new Date(date.getTime() - 2 * DAY),
      });
      const when = new Date(actualStart.getTime() + (minutes + 30) * 60e3);
      await Review.create({
        bookingId: booking._id, customerId: customer._id, barberId: barber.user._id, branchId: branch._id,
        rating, comment: pick(COMMENTS[rating]),
        aiSentiment: rating >= 4 ? SENTIMENTS.POSITIVE : rating === 3 ? SENTIMENTS.NEUTRAL : SENTIMENTS.NEGATIVE,
        aiConfidence: 0.85, deletedAt: null, createdAt: when, updatedAt: when,
      });
      barber.sum += rating; barber.count++;
      branchSum += rating; branchCount++;
    }

    // Ratings shown in the app match the reviews above.
    const avg = (s, c) => (c ? Math.round((s / c) * 10) / 10 : 0);
    await Branch.updateOne({ _id: branch._id }, { $set: { avgRating: avg(branchSum, branchCount), ratingCount: branchCount } });
    for (const b of barbers) {
      await BarberProfile.updateOne({ _id: b.profile._id }, { $set: { avgRating: avg(b.sum, b.count), ratingCount: b.count } });
    }
    created++;
    console.log(`  ${area.padEnd(16)} ${name.padEnd(26)} rating ${avg(branchSum, branchCount)} (${branchCount} reviews)`);
  }
  console.log(`Created ${created} demo salons. Demo accounts use emails ending ${DOMAIN}; password ${PASSWORD}.`);
};

await mongoose.connect(process.env.MONGO_URI);
try {
  if (process.argv.includes("--remove")) await remove();
  else await create();
} finally {
  await mongoose.disconnect();
}
