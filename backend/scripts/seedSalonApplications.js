// Seeds a few synthetic salon applications so the Super Admin app can be tested.
//
//   node scripts/seedSalonApplications.js            create (safe to repeat)
//   node scripts/seedSalonApplications.js --remove   delete everything this script created
//
// Everything is fake and labelled "QA": owners use emails qa-owner-N@trimly-qa.com. Only DRAFT,
// PENDING and REJECTED applications are created, never APPROVED, so no customer ever sees
// them. Photos are small generated images (private storefront through the real storage
// when it is configured, otherwise the applications are created without photos).
//
// QA owner password (test only): QaOwner@123
import "../config/env.js";
import { setServers } from "dns";
import zlib from "zlib";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import { buildInitialSalonApproval } from "../config/salonApproval.js";
import { isMediaConfigured, uploadImage, destroyImage } from "../services/media/mediaStorage.js";

setServers(["8.8.8.8", "1.1.1.1"]);

const PASSWORD = "QaOwner@123";
const users = () => mongoose.connection.collection("users");
const branches = () => mongoose.connection.collection("branches");
const HOUR = 3600e3;

const HOURS = [
  ...["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].map((dayOfWeek) => ({
    dayOfWeek, openTime: "10:00", closeTime: "21:00", isClosed: false,
  })),
  { dayOfWeek: "SUNDAY", isClosed: true },
];

// name, area, [lng, lat], status, hours since submission, type
const OWNERS = [
  { n: 1, name: "Ayesha Khan", cnic: "42101-9990001-2", salon: { name: "QA Glow Studio", area: "Clifton", at: [67.0299, 24.8138], status: "PENDING", ago: 30, type: "WOMEN", color: [193, 141, 78] } },
  { n: 2, name: "Bilal Ahmed", cnic: "42101-9990002-4", salon: { name: "QA The Gentlemen's Cut", area: "Gulshan-e-Iqbal", at: [67.0822, 24.9215], status: "PENDING", ago: 3, type: "MEN", color: [64, 55, 45] } },
  { n: 3, name: "Sana Malik", cnic: "42101-9990003-6", salon: { name: "QA Rose Petal Salon", area: "DHA Phase 6", at: [67.0645, 24.7936], status: "PENDING", ago: 52, type: "UNISEX", color: [166, 99, 120], resubmission: true } },
  { n: 4, name: "Hamza Ali", cnic: "42101-9990004-8", salon: { name: "QA Royal Barbers", area: "Bahadurabad", at: [67.0698, 24.8832], status: "REJECTED", ago: 80, type: "MEN", color: [77, 100, 120], reason: "The map pin is not on the shop. Please move it to the shop entrance and submit again." } },
  { n: 5, name: "Zara Hussain", cnic: "42101-9990005-0", salon: { name: "QA Zara Beauty Lounge", area: "North Nazimabad", at: [67.0420, 24.9380], status: "DRAFT", color: [120, 90, 140] } },
  { n: 6, name: "Usman Raza", cnic: "42101-9990006-2", salon: null }, // owner who has not started a salon
];

// Small solid-colour PNG (no image library needed).
const png = ([r, g, b], w = 480, h = 320) => {
  const crc = (buf) => {
    let c, crcv = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = (crcv ^ buf[i]) & 0xff;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcv = (crcv >>> 8) ^ c;
    }
    return (crcv ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) {
      const shade = 0.75 + 0.25 * (y / h); // soft vertical gradient
      row[1 + x * 3] = Math.round(r * shade);
      row[2 + x * 3] = Math.round(g * shade);
      row[3 + x * 3] = Math.round(b * shade);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

const email = (n) => `qa-owner-${n}@trimly-qa.com`;
const phone = (n) => `039000000${n}0`.slice(0, 11);

const remove = async () => {
  const owners = await users().find({ email: /^qa-owner-\d+@trimly-qa\.com$/ }).toArray();
  const ids = owners.map((o) => o._id);
  const salons = await branches().find({ ownerId: { $in: ids } }).toArray();
  for (const salon of salons) for (const p of salon.photos || []) await destroyImage(p);
  const b = await branches().deleteMany({ ownerId: { $in: ids } });
  const u = await users().deleteMany({ _id: { $in: ids } });
  console.log(`Removed ${b.deletedCount} QA salons and ${u.deletedCount} QA owners.`);
};

const create = async () => {
  const hash = await bcrypt.hash(PASSWORD, 10);
  const media = isMediaConfigured();
  if (!media) console.log("Photo storage is not configured: applications are created without photos.");
  let made = 0;

  for (const o of OWNERS) {
    let owner = await users().findOne({ email: email(o.n) });
    if (!owner) {
      owner = {
        _id: new mongoose.Types.ObjectId(), name: o.name, email: email(o.n), phone: phone(o.n), cnic: o.cnic,
        password: hash, roles: ["SALON_OWNER"], isVerified: true, deletedAt: null,
        salonApproval: buildInitialSalonApproval(["SALON_OWNER"]),
        createdAt: new Date(Date.now() - 9 * 24 * HOUR), updatedAt: new Date(),
      };
      await users().insertOne(owner);
    }
    const s = o.salon;
    if (!s || (await branches().findOne({ ownerId: owner._id, name: s.name }))) continue;

    const _id = new mongoose.Types.ObjectId();
    const photos = [];
    if (media) {
      const front = await uploadImage(png(s.color), { applicationId: String(_id), purpose: "STOREFRONT", isPrivate: true });
      photos.push({ _id: new mongoose.Types.ObjectId(), purpose: "STOREFRONT", publicId: front.publicId, format: front.format, bytes: front.bytes, url: null, isPrivate: true, uploadedAt: new Date() });
      if (s.status !== "DRAFT") {
        const cover = await uploadImage(png(s.color.map((v) => Math.min(255, v + 40)), 640, 360), { applicationId: String(_id), purpose: "COVER", isPrivate: false });
        photos.push({ _id: new mongoose.Types.ObjectId(), purpose: "COVER", publicId: cover.publicId, format: cover.format, bytes: cover.bytes, url: cover.url, isPrivate: false, uploadedAt: new Date() });
      }
    }

    const submitted = s.status === "DRAFT" ? null : new Date(Date.now() - s.ago * HOUR);
    const history = [];
    if (s.resubmission) history.push({ revision: 2, decision: "REJECTED", reason: "Storefront photo is unclear. Please upload a clear photo of the shop front.", reviewedAt: new Date(Date.now() - (s.ago + 20) * HOUR) });
    if (s.status === "REJECTED") history.push({ revision: 3, decision: "REJECTED", reason: s.reason, reviewedAt: new Date(Date.now() - (s.ago - 10) * HOUR) });

    await branches().insertOne({
      _id, ownerId: owner._id, name: s.name, address: `Shop ${o.n * 4}, Main Boulevard`, area: s.area, city: "Karachi",
      businessPhone: `021345600${o.n}0`.slice(0, 11), salonType: s.type,
      description: "Test salon created for admin review testing.", amenities: ["Air conditioning", "WiFi", "Parking"],
      location: { type: "Point", coordinates: s.at }, openingHours: HOURS, policy: {},
      photos, approvalStatus: s.status, revision: s.status === "DRAFT" ? 2 : 3,
      submittedAt: submitted, submittedRevision: submitted ? 3 : null,
      reviewedAt: s.status === "REJECTED" ? new Date(Date.now() - (s.ago - 10) * HOUR) : null,
      rejectionReason: s.status === "REJECTED" ? s.reason : null, reviewHistory: history,
      isOpen: true, avgRating: 0, ratingCount: 0, deletedAt: null,
      createdAt: new Date(Date.now() - (s.ago || 1) * HOUR - 6 * HOUR), updatedAt: new Date(),
    });
    made++;
    console.log(`  ${s.status.padEnd(8)} ${s.name}`);
  }
  console.log(`Created ${made} QA salons. QA owners log in with their email and the password at the top of this script.`);
};

await mongoose.connect(process.env.MONGO_URI);
try {
  if (process.argv.includes("--remove")) await remove();
  else await create();
} finally {
  await mongoose.disconnect();
}
