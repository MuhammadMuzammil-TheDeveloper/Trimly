// Adds 5 demo customers with COMPLETED bookings and reviews on the demo salons
// (run scripts/seedDemoSalons.js first). Each customer has a favourite salon they keep
// coming back to, so the recommendation feature has real history to work with.
//
//   node scripts/seedDemoCustomers.js            create (safe to repeat; existing customers are skipped)
//   node scripts/seedDemoCustomers.js --remove   delete these customers, their bookings and reviews
//
// Demo emails: demo-guest-N@trimly-demo.com, password DemoPass@123 (same domain as the demo
// salons, so seedDemoSalons.js --remove also cleans these users up).
import "../config/env.js";
import { setServers } from "dns";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import User from "../model/userModel.js";
import Branch from "../model/branchModel.js";
import Service from "../model/serviceModel.js";
import BarberProfile from "../model/barberProfileModel.js";
import Booking from "../model/bookingModel.js";
import Review from "../model/reviewModel.js";
import Status from "../model/statusModel.js";
import { SENTIMENTS } from "../config/sentiment.js";

setServers(["8.8.8.8", "1.1.1.1"]);

const PASSWORD = "DemoPass@123";
const DAY = 86400e3;
const GUESTS = [
  { name: "Ahmed Raza", gender: "men", bookings: 6 },
  { name: "Saad Hussain", gender: "men", bookings: 5 },
  { name: "Mariam Fatima", gender: "women", bookings: 6 },
  { name: "Zainab Ali", gender: "women", bookings: 5 },
  { name: "Daniyal Sheikh", gender: "men", bookings: 4 },
];
const COMMENTS = {
  5: ["Always a great experience here.", "My go-to salon now. Highly recommended!", "Perfect cut again, thank you."],
  4: ["Good service, will come back.", "Nice work and friendly staff."],
  3: ["It was okay, a little rushed."],
};
const pad = (n, l) => String(n).padStart(l, "0");
const hhmm = (m) => `${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`;
let seed = 777;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const emailOf = (i) => `demo-guest-${i}@trimly-demo.com`;

const refreshRatings = async (branchIds, barberIds) => {
  for (const [field, ids, model] of [["branchId", branchIds, Branch], ["barberId", barberIds, null]]) {
    const rows = await Review.aggregate([
      { $match: { [field]: { $in: ids }, deletedAt: null } },
      { $group: { _id: `$${field}`, avg: { $avg: "$rating" }, n: { $sum: 1 } } },
    ]);
    for (const r of rows) {
      const set = { avgRating: Math.round(r.avg * 10) / 10, ratingCount: r.n };
      if (model) await Branch.updateOne({ _id: r._id }, { $set: set });
      else await BarberProfile.updateOne({ userId: r._id }, { $set: set });
    }
  }
};

const remove = async () => {
  const users = await User.find({ email: /^demo-guest-\d+@trimly-demo\.com$/ }).select("_id");
  const ids = users.map((u) => u._id);
  const reviews = await Review.find({ customerId: { $in: ids } }).select("branchId barberId");
  const r = await Review.deleteMany({ customerId: { $in: ids } });
  const b = await Booking.deleteMany({ customerId: { $in: ids } });
  const u = await User.deleteMany({ _id: { $in: ids } });
  await refreshRatings([...new Set(reviews.map((x) => x.branchId))], [...new Set(reviews.map((x) => x.barberId))]);
  console.log(`Removed ${u.deletedCount} customers, ${b.deletedCount} bookings, ${r.deletedCount} reviews.`);
};

const create = async () => {
  const demoOwners = await User.find({ email: /^demo-owner-\d+@trimly-demo\.com$/ }).select("_id");
  const salons = await Branch.find({ ownerId: { $in: demoOwners.map((o) => o._id) }, approvalStatus: "APPROVED", deletedAt: null });
  if (salons.length < 4) throw new Error("Demo salons not found. Run scripts/seedDemoSalons.js first.");
  const completed = await Status.findOne({ name: "COMPLETED", type: "BOOKING" });
  if (!completed) throw new Error("COMPLETED booking status is missing.");
  const hash = await bcrypt.hash(PASSWORD, 10);

  const touchedBranches = new Set();
  const touchedBarbers = new Set();
  let made = 0;

  for (const [index, guest] of GUESTS.entries()) {
    const n = index + 1;
    if (await User.findOne({ email: emailOf(n) })) continue;
    const customer = await User.create({
      name: guest.name, email: emailOf(n), phone: `0393${pad(n, 7)}`, password: hash,
      roles: ["CUSTOMER"], isVerified: true, deletedAt: null,
    });

    // Salons that suit this customer; the first is the favourite they keep returning to.
    const wanted = salons.filter((s) => s.salonType === "UNISEX" || s.salonType === (guest.gender === "men" ? "MEN" : "WOMEN"));
    const favourite = wanted[(n * 3) % wanted.length];
    const others = wanted.filter((s) => String(s._id) !== String(favourite._id));
    const plan = [favourite, favourite, favourite, ...others].slice(0, guest.bookings);
    if (plan.length < guest.bookings) while (plan.length < guest.bookings) plan.push(favourite);

    for (const [i, salon] of plan.entries()) {
      const services = await Service.find({ branchId: salon._id, deletedAt: null });
      const barbers = await BarberProfile.find({ currentBranchId: salon._id, deletedAt: null });
      const barber = String(salon._id) === String(favourite._id) ? barbers[0] : pick(barbers);
      const chosen = [pick(services), ...(rnd() < 0.35 ? [pick(services)] : [])].filter((s, k, a) => a.indexOf(s) === k);
      const minutes = chosen.reduce((s, x) => s + x.durationMinutes, 0);
      const total = chosen.reduce((s, x) => s + x.price, 0);

      // Find a free slot for this barber (one active booking per barber, date and start time).
      let date, startMin;
      for (let tries = 0; tries < 30; tries++) {
        const daysAgo = 3 + Math.floor((i / plan.length) * 50) + Math.floor(rnd() * 6);
        date = new Date(Date.now() - daysAgo * DAY);
        date.setUTCHours(0, 0, 0, 0);
        startMin = (11 + Math.floor(rnd() * 7)) * 60 + (rnd() < 0.5 ? 0 : 30);
        const clash = await Booking.exists({ barberId: barber.userId, bookingDate: date, startTime: hhmm(startMin), isActive: true });
        if (!clash) break;
        date = null;
      }
      if (!date) continue;

      const rating = String(salon._id) === String(favourite._id) ? (rnd() < 0.7 ? 5 : 4) : pick([3, 4, 4, 5]);
      const actualStart = new Date(date.getTime() + (startMin + 2) * 60e3);
      const booking = await Booking.create({
        appointmentCode: `DG${n}${pad(i + 1, 2)}${pad(Math.floor(rnd() * 9000) + 1000, 4)}`,
        customerId: customer._id, barberId: barber.userId, branchId: salon._id, statusId: completed._id,
        bookingDate: date, startTime: hhmm(startMin), endTime: hhmm(startMin + minutes),
        actualStartTime: actualStart, actualEndTime: new Date(actualStart.getTime() + minutes * 60e3), customerPresent: true,
        services: chosen.map((s) => ({ serviceId: s._id, name: s.name, price: s.price, durationMinutes: s.durationMinutes })),
        totalAmount: total, depositAmount: Math.round(total * 0.3), isActive: true, deletedAt: null,
        createdAt: new Date(date.getTime() - 2 * DAY),
      });
      const when = new Date(actualStart.getTime() + (minutes + 45) * 60e3);
      await Review.create({
        bookingId: booking._id, customerId: customer._id, barberId: barber.userId, branchId: salon._id, rating,
        comment: pick(COMMENTS[rating]),
        aiSentiment: rating >= 4 ? SENTIMENTS.POSITIVE : SENTIMENTS.NEUTRAL, aiConfidence: 0.85,
        deletedAt: null, createdAt: when, updatedAt: when,
      });
      touchedBranches.add(String(salon._id));
      touchedBarbers.add(String(barber.userId));
    }
    made++;
    console.log(`  ${guest.name.padEnd(16)} ${plan.length} completed bookings with reviews, favourite: ${favourite.name}`);
  }

  await refreshRatings([...touchedBranches].map((id) => new mongoose.Types.ObjectId(id)), [...touchedBarbers].map((id) => new mongoose.Types.ObjectId(id)));
  console.log(`Created ${made} customers. Login: demo-guest-N@trimly-demo.com / ${PASSWORD}`);
};

await mongoose.connect(process.env.MONGO_URI);
try {
  if (process.argv.includes("--remove")) await remove();
  else await create();
} finally {
  await mongoose.disconnect();
}
