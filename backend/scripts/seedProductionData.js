// Builds the Trimly production-style database in one run.
//
//   node scripts/seedProductionData.js            seed an EMPTY database (default: trimly_prod)
//   node scripts/seedProductionData.js --reset    drop that database first, then seed
//
// The connection comes from MONGO_URI; only the database name is replaced
// (SEED_DB_NAME, default "trimly_prod"). It refuses to touch "trimly_dev".
//
// TWO KINDS OF SALONS
//   1. REAL LISTINGS: real business names/addresses/phones taken from public web pages.
//      Their services, prices, stylists, hours and map pins are SAMPLE values and must be
//      confirmed with each business. They get NO reviews, ratings or bookings on purpose.
//   2. TEST SALONS ("Trimly Test Salon ..."): fictional. All bookings, payments, refunds,
//      reviews, chats, loyalty, queue and other scenarios live only on these.
//
// No notification or WhatsApp reminder is left in a sendable state.
// Seeded accounts use emails ending @trimly-seed.com, password DemoPass@123.
import "../config/env.js";
import fs from "node:fs";
import { setServers } from "node:dns";
import mongoose from "mongoose";
import bcrypt from "bcrypt";

import User from "../model/userModel.js";
import Branch from "../model/branchModel.js";
import Category from "../model/categoryModel.js";
import Service from "../model/serviceModel.js";
import ServicePriceHistory from "../model/servicePriceHistoryModel.js";
import ServiceDiscount from "../model/serviceDiscountModel.js";
import DiscountSuggestion from "../model/discountSuggestionModel.js";
import BarberProfile from "../model/barberProfileModel.js";
import BarberSchedule from "../model/barberScheduleModel.js";
import BarberBreak from "../model/barberBreakModel.js";
import BarberLeave from "../model/barberLeaveModel.js";
import ScheduleUpdateRequest from "../model/scheduleUpdateRequestModel.js";
import Booking from "../model/bookingModel.js";
import BookingQueue from "../model/bookingQueueModel.js";
import Payment from "../model/paymentModel.js";
import Refund from "../model/refundModel.js";
import Review from "../model/reviewModel.js";
import Favorite from "../model/favoriteModel.js";
import LoyaltyEntry from "../model/loyaltyEntryModel.js";
import LoyaltyQuote from "../model/loyaltyQuoteModel.js";
import Notification from "../model/notificationModel.js";
import WhatsAppReminder from "../model/whatsappReminderModel.js";
import Conversation from "../model/conversationModel.js";
import Message from "../model/messageModel.js";
import ChatReport from "../model/chatReportModel.js";
import AiHairstyleRequest from "../model/aiHairstyleRequestModel.js";
import AuthToken from "../model/authTokenModel.js";
import Status from "../model/statusModel.js";

setServers(["8.8.8.8", "1.1.1.1"]);

const DB_NAME = process.env.SEED_DB_NAME || "trimly_prod";
const PASSWORD = "DemoPass@123";
const DOMAIN = "@trimly-seed.com";
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const WEEK_DAYS = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];

// Approximate area centres [lng, lat]
const AREAS = {
  "North Nazimabad": [67.0462, 24.9385],
  Ziauddin: [67.0418, 24.9285],
  "Gulshan-e-Iqbal": [67.0900, 24.9200],
  NIPA: [67.0975, 24.9178],
  "Gulistan-e-Johar": [67.1310, 24.9170],
  DHA: [67.0650, 24.8000],
  Garden: [67.0280, 24.8760],
  Korangi: [67.1290, 24.8390],
};

// [name, area, address, phone, type, [lng, lat]?]
const REAL_SALONS = [
  // Korangi
  ["Lavish Women Salon", "Korangi", "House 8, Sector 35-D, Opposite Rangers Headquarters, Korangi No. 5", "03364440108", "WOMEN"],
  ["Lavish Men's Salon", "Korangi", "House 9, Sector 35-D, Opposite Memon Institute, Korangi No. 5", "03364440120", "MEN"],
  ["Hello Cutie Salon", "Korangi", "Shop M/7-8, 1st Floor, Aman Orchid Residency, Korangi Crossing Road", "03338224567", "WOMEN"],
  ["Al Nasir Salon", "Korangi", "Shop 359, Main Street, Korangi Crossing Road, Bhittai Colony", "03036769828", "MEN"],
  ["Misbah Beauty Parlour", "Korangi", "House T-597, Main Road Korangi No. 2, Near Nadeem Poly Clinic", "03332139794", "WOMEN"],
  ["Arshi's Beauty Saloon & Training Center", "Korangi", "House 29, Area 36/E, Korangi No. 6", "03452106304", "WOMEN"],
  ["Womenza Beauty Parlor", "Korangi", "D-433, Korangi", "03012235136", "WOMEN"],
  // Ziauddin (near Ziauddin Hospital, North Nazimabad)
  ["Zakia Rukia Salon & Spa", "Ziauddin", "Bungalow E-59/2, Block F, Near Ziauddin Hospital, North Nazimabad", "03303450123", "WOMEN", [67.0418062, 24.9284408]],
  ["Fabiolla Beauty Parlour", "Ziauddin", "Block H, North Nazimabad", "02136647157", "WOMEN"],
  ["Najla's Beauty Clinic & Institute", "Ziauddin", "5 Sir Syed Ahmed Road, Block H, North Nazimabad", "", "WOMEN"],
  // North Nazimabad
  ["Sana Sarah's Salon & Studio", "North Nazimabad", "Shop 1, Plot B-75, Block L, Food Street, North Nazimabad", "03331702212", "WOMEN"],
  ["Binori Salon & Spa", "North Nazimabad", "House B-366, Block N, North Nazimabad", "", "WOMEN"],
  ["Roses Salon", "North Nazimabad", "64, 6th Street South, Block N, North Nazimabad", "03343062003", "WOMEN", [67.0565994, 24.9467667]],
  ["Sanam Marvee Salon", "North Nazimabad", "Anum Vista Apartments, Block L, North Nazimabad", "02136641494", "WOMEN", [67.0488849, 24.9435474]],
  ["Heer Salon", "North Nazimabad", "A-57, 5th Street South, Block H, North Nazimabad", "02136643790", "WOMEN", [67.0466892, 24.9364149]],
  ["Sabs Nazimabad", "North Nazimabad", "Saima Paari Tower, Plot D-7, Block D, North Nazimabad", "03094543333", "WOMEN"],
  ["Depilex North Nazimabad", "North Nazimabad", "C-16, Block I, Near Five Star, North Nazimabad", "03002770089", "WOMEN"],
  ["Shazia's Salon", "North Nazimabad", "Shop G-8, Ajwa Residency, Block L, North Nazimabad", "", "WOMEN"],
  ["Lavish Beauty Salon by Asma Sayani", "North Nazimabad", "A-347, Block C, North Nazimabad", "", "WOMEN"],
  ["Rose Beauty Parlour", "North Nazimabad", "D-25, Block I, Behind Imam Clinic, North Nazimabad", "02136636824", "WOMEN"],
  ["Mah Rose Beauty Parlour", "North Nazimabad", "A-589, Block H, North Nazimabad", "", "WOMEN"],
  ["Barberians Men's Salon", "North Nazimabad", "Plot A86, Block J, Near Rainbow Bakery, North Nazimabad", "03333270806", "MEN"],
  ["NZ Gents Men's Salon", "North Nazimabad", "B-310, Block L, North Nazimabad", "03312224808", "MEN"],
  ["Hair Inn", "North Nazimabad", "Plot SB 4, Block K, North Nazimabad", "03363482011", "MEN"],
  ["Lavish Men's Saloon North Nazimabad", "North Nazimabad", "B-184, Block L, Near Karachi Dental College", "03364440083", "MEN"],
  // Gulshan-e-Iqbal
  ["Trends by Rukhsar Virani", "Gulshan-e-Iqbal", "FL-17, KDA Market, Block 3, Gulshan-e-Iqbal", "03364119987", "WOMEN", [67.0944067, 24.9204612]],
  ["Atelier by Peng", "Gulshan-e-Iqbal", "A-202, KDA Market, Block 3, Gulshan-e-Iqbal", "03015743996", "UNISEX"],
  ["Ivory Salon by Anum Zubair", "Gulshan-e-Iqbal", "C-5, Allama Shabbir Ahmed Usmani Road, Block 13-D", "03452345055", "WOMEN", [67.0857628, 24.9197005]],
  ["Najlas Beauty Parlor", "Gulshan-e-Iqbal", "Block 3, Gulshan-e-Iqbal", "03362542923", "WOMEN"],
  ["The Canvas Beauty Bar", "Gulshan-e-Iqbal", "A-298, Allama Shabbir Ahmed Usmani Road, Block 2", "03002227176", "WOMEN", [67.0878833, 24.9218663]],
  ["Lavish Women Salon Gulshan", "Gulshan-e-Iqbal", "C-26, Block 10-A, Main Rashid Minhas Road", "03322697209", "WOMEN"],
  ["AIMS Beauty Salon", "Gulshan-e-Iqbal", "Block 13-D/2, Wasim Bagh, Gulshan-e-Iqbal", "03339368111", "WOMEN", [67.0784613, 24.9096419]],
  ["The Sabs Salon", "Gulshan-e-Iqbal", "FL-3, Block 4, Gulshan-e-Iqbal", "02134960510", "WOMEN", [67.0993602, 24.9307676]],
  // NIPA (Gulshan blocks 5-7, around NIPA Chowrangi)
  ["TBS The Barber Shop Block 5", "NIPA", "Shop 58, Noman Center, Rashid Minhas Road, Block 5, Gulshan-e-Iqbal", "03368538176", "MEN"],
  ["Axe Men Salon", "NIPA", "Block 7, Gulshan-e-Iqbal", "03218962377", "MEN"],
  ["Majestic Hair Salon for Men", "NIPA", "R-102, Ground Floor, Block 6, Gulshan-e-Iqbal", "", "MEN"],
  ["Club Monaco Premium Men's Salon & Spa", "NIPA", "R-58, Block 6, KDA Scheme 24, Gulshan-e-Iqbal", "", "MEN"],
  // Gulistan-e-Johar
  ["Studio Pink Salon & Spa", "Gulistan-e-Johar", "A-7, Alliance Arcade, Block 15", "03331711064", "WOMEN"],
  ["Fairy's Beauty Saloon & Studio", "Gulistan-e-Johar", "Shop B-1, Hashim Residency, Block 14", "03009268552", "WOMEN"],
  ["Royal Men's Salon", "Gulistan-e-Johar", "Johar Mor, Gulistan-e-Johar", "03022001366", "MEN"],
  ["Sana Sarah Salon Johar", "Gulistan-e-Johar", "C-104, Block 15", "03172129212", "WOMEN"],
  ["Lavish Women Salon Johar", "Gulistan-e-Johar", "Bungalow A-5, Near Kamran Chowrangi, Block 4", "03364440129", "WOMEN"],
  ["Shagufta Ejaz Beauty Salon", "Gulistan-e-Johar", "Block 17, Gulistan-e-Johar", "02134664962", "WOMEN"],
  ["Zakia Rukia Salon & Spa Johar", "Gulistan-e-Johar", "Bungalow A-126, Block 17", "", "WOMEN"],
  ["The Lash Studio Karachi", "Gulistan-e-Johar", "Plot A-34, Ground Floor, Block 5, KDA Scheme 36", "03111444969", "WOMEN"],
  ["TBS The Barber Shop Johar", "Gulistan-e-Johar", "29 Empire Centre, Block B, Gulistan-e-Johar", "03368538176", "MEN"],
  ["Lavish Men's Saloon Mosmiyat", "Gulistan-e-Johar", "A-5, Block 4, Gulistan-e-Johar", "03364440061", "MEN"],
  // DHA
  ["Peng Salon DHA Phase 1", "DHA", "Building 103, Lane 7, DHA Phase 1", "03095556247", "UNISEX"],
  ["Peng Salon Tauheed Commercial", "DHA", "27-C, Tauheed Commercial Area, DHA Phase 5", "03095556233", "UNISEX"],
  ["Atelier by Peng DHA", "DHA", "35-C, Lane 4, Khayaban-e-Shahbaz, DHA Phase 6", "03095556237", "UNISEX"],
  ["The Iconic Salon & Spa", "DHA", "6-C, Lane 6, Bukhari Commercial, DHA Phase 6", "03152222235", "UNISEX"],
  ["Hina Khan Salon & Spa", "DHA", "Plot 29-C, Lane 10, Bukhari Commercial, DHA Phase 6", "03472533582", "WOMEN"],
  ["Revival Beauty & Massage Salon", "DHA", "23-C, Khayaban-e-Sehar, DHA Phase 6", "03452447197", "WOMEN"],
  ["Cisaille Beauty Salon & Spa", "DHA", "Shop 2, Plot 3-C, South Park Avenue, DHA Phase 2", "02135888066", "WOMEN"],
  ["Gillan Salon & Spa", "DHA", "10-C, Nishat Lane 1, DHA Phase 6", "02135240167", "WOMEN"],
  ["Lavish Hair & Beauty DHA", "DHA", "Shop 1, Building 21-C, Rahat Commercial Lane 3", "03319055590", "UNISEX"],
  ["Debonair Salon", "DHA", "Seher Commercial, DHA Phase 7", "03070881490", "UNISEX"],
  ["Jstyle Men's Salon", "DHA", "Shop 02, Plot 14-C, Rahat Commercial Lane 1, DHA Phase 6", "03700150168", "MEN"],
  ["Asian Men Salon", "DHA", "C-44, Badar Commercial, DHA Phase 5", "02135161373", "MEN"],
  ["N-Gents", "DHA", "48-C, Lane 9, Bukhari Commercial, DHA Phase 6", "", "MEN"],
  ["The Men's Salon by Peng", "DHA", "27-C, Tauheed Commercial Area, DHA Phase 5", "02135867636", "MEN"],
  ["TONI&GUY Bukhari", "DHA", "44-C, Khayaban-e-Bukhari, DHA Phase 6", "", "UNISEX"],
  ["NABILA Bukhari", "DHA", "Building 48-C, Lane 9, Bukhari Commercial, DHA Phase 6", "", "UNISEX"],
  // Garden and Soldier Bazaar
  ["Al Habib Hair Saloon", "Garden", "Lawrence Plaza, Bhatti Compound, Garden West", "", "MEN"],
  ["Saira'z Beauty Salon", "Garden", "G3, Dulara Avenue, Soldier Bazaar No. 3", "02132242353", "WOMEN"],
  ["Senses By Naz", "Garden", "277 Britto Road, Soldier Bazaar", "02132259794", "WOMEN"],
  ["Nurjis Jafri Salon & Studio", "Garden", "Kiran Apartment, Clayton Road, Soldier Bazaar", "03171160590", "WOMEN"],
  ["Sofia's Beauty Parlour", "Garden", "Al Noor Terrace, Nishtar Road, Near Garden East", "03022078482", "WOMEN"],
  ["Aelysh Beauty Salon", "Garden", "Possman Street, Soldier Bazaar", "", "WOMEN"],
  ["Red Rose Beauty Parlour", "Garden", "Belle View Apartments, Nishtar Road", "", "WOMEN"],
];

// [category, service, price, minutes]
const MENU = {
  MEN: [["Hair", "Classic Haircut", 700, 30], ["Hair", "Fade and Style", 900, 40], ["Beard", "Beard Trim", 400, 20], ["Hair", "Haircut and Beard Combo", 1100, 50], ["Skin", "Men Facial", 1800, 45]],
  WOMEN: [["Hair", "Haircut and Blow Dry", 1800, 45], ["Hair", "Hair Colour", 5000, 120], ["Skin", "Deep Cleanse Facial", 3000, 60], ["Beauty", "Threading and Waxing", 1000, 30], ["Beauty", "Manicure and Pedicure", 2500, 70]],
  UNISEX: [["Hair", "Haircut", 1200, 40], ["Hair", "Hair Spa Treatment", 3000, 60], ["Beard", "Beard Grooming", 600, 25], ["Skin", "Facial", 2500, 50], ["Hair", "Highlights", 4500, 100]],
};

let seed = 20261223;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const pad = (n, l) => String(n).padStart(l, "0");
const hhmm = (m) => `${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`;
const oid = () => new mongoose.Types.ObjectId();
const today = () => new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date())}T00:00:00.000Z`);
const dayOffset = (n) => new Date(today().getTime() + n * DAY);
const isoDay = (d) => d.toISOString().slice(0, 10);

// ---------------------------------------------------------------- statuses
// Same list as scripts/seedStatuses.js (read from it so the two cannot drift).
const loadStatuses = async () => {
  const source = fs.readFileSync(new URL("./seedStatuses.js", import.meta.url), "utf8");
  const match = source.match(/const statuses = (\[[\s\S]*?\n\]);/);
  if (!match) throw new Error("Could not read the status list from seedStatuses.js");
  const list = new Function(`return ${match[1]}`)();
  const map = new Map();
  for (const s of list) {
    const doc = await Status.findOneAndUpdate(
      { name: s.name, type: s.type }, { $setOnInsert: s }, { upsert: true, returnDocument: "after" },
    );
    map.set(`${s.type}:${s.name}`, doc._id);
  }
  return (type, name) => {
    const id = map.get(`${type}:${name}`);
    if (!id) throw new Error(`Missing status ${type}:${name}`);
    return id;
  };
};

// ---------------------------------------------------------------- builders
let phoneNo = 0;
let hash;
const newUser = (name, key, roles, extra = {}) =>
  User.create({
    name, email: `${key}${DOMAIN}`, phone: `0390${pad(++phoneNo, 7)}`, password: hash,
    roles, isVerified: true, deletedAt: null, ...extra,
  });

const newOwner = (name, key, no, status = "APPROVED") =>
  newUser(name, key, ["SALON_OWNER"], { cnic: `42101-90${pad(no, 5)}-${no % 10}`, salonApproval: { status } });

const openingHours = () =>
  WEEK_DAYS.map((dayOfWeek) =>
    dayOfWeek === "SUNDAY"
      ? { dayOfWeek, openTime: "12:00", closeTime: "20:00", isClosed: false }
      : { dayOfWeek, openTime: "10:00", closeTime: "21:00", isClosed: false },
  );

const jitter = ([lng, lat]) => [+(lng + (rnd() - 0.5) * 0.008).toFixed(6), +(lat + (rnd() - 0.5) * 0.008).toFixed(6)];

const addMenu = async (branch, owner, type) => {
  const categories = {};
  const services = [];
  for (const [cat, name, price, minutes] of MENU[type]) {
    categories[cat] ||= await Category.create({ branchId: branch._id, name: cat, description: `${cat} services`, isActive: true, deletedAt: null });
    const service = await Service.create({
      branchId: branch._id, categoryId: categories[cat]._id, name, description: `${name} at ${branch.name}`,
      price, durationMinutes: minutes, isActive: true, deletedAt: null,
    });
    await ServicePriceHistory.create({ serviceId: service._id, oldPrice: 0, newPrice: price, changedBy: owner._id });
    services.push(service);
  }
  return services;
};

const addBarber = async (branch, name, key, type, joinedAt) => {
  const user = await newUser(name, key, ["BARBER"]);
  const profile = await BarberProfile.create({
    userId: user._id, currentBranchId: branch._id,
    employmentHistory: [{ branchId: branch._id, joinedAt, leftAt: null }],
    bio: "Sample profile.", specialties: MENU[type].slice(0, 3).map((s) => s[1]),
    isAvailable: true, deletedAt: null,
  });
  await BarberSchedule.insertMany(
    WEEK_DAYS.map((d) => ({
      barberProfileId: profile._id, dayOfWeek: d, startTime: "10:00", endTime: "20:00",
      breakStart: "14:00", breakEnd: "15:00", isWorkingDay: d !== "SUNDAY", deletedAt: null,
    })),
  );
  return { user, profile };
};

// ---------------------------------------------------------------- real listings
const seedRealSalons = async () => {
  const listedAt = dayOffset(-30);
  let no = 0;
  for (const [name, area, address, phone, type, exact] of REAL_SALONS) {
    no++;
    const owner = await newOwner("Listing Owner", `listing-owner-${no}`, no);
    const branch = await Branch.create({
      ownerId: owner._id, name, address: `${address}, Karachi`, area, city: "Karachi",
      businessPhone: phone || undefined, salonType: type,
      description: "Listing compiled from public sources. Services, prices, stylists, timings and map pin are sample values to be confirmed with the salon.",
      amenities: ["Air conditioning"], location: { type: "Point", coordinates: exact || jitter(AREAS[area]) },
      openingHours: openingHours(), policy: {}, isOpen: true, approvalStatus: "APPROVED", revision: 1,
      submittedAt: listedAt, submittedRevision: 1, reviewedAt: listedAt, avgRating: 0, ratingCount: 0, deletedAt: null,
    });
    await addMenu(branch, owner, type);
    await addBarber(branch, "Stylist One", `listing-barber-${no}-1`, type, listedAt);
    await addBarber(branch, "Stylist Two", `listing-barber-${no}-2`, type, listedAt);
    if (no % 10 === 0) console.log(`  real listings: ${no}/${REAL_SALONS.length}`);
  }
  console.log(`  real listings: ${no} salons`);
};

// ---------------------------------------------------------------- test salons + scenarios
const CUSTOMER_NAMES = ["Ahmed Raza", "Saad Hussain", "Mariam Fatima", "Zainab Ali", "Daniyal Sheikh", "Hira Khan", "Bilal Ansari", "Komal Memon", "Usman Baig", "Nida Siddiqui", "Faraz Qureshi", "Sadia Malik"];
const BARBER_NAMES = ["Ali Hamza", "Kamran Ahmed", "Imran Khan", "Waqas Ali", "Sana Tariq", "Hina Raza", "Farhan Malik", "Junaid Sheikh", "Iqra Noor", "Rabia Khan", "Adeel Ahmed", "Talha Baig", "Asad Raza", "Mehwish Ali", "Yasir Khan", "Owais Memon", "Danish Ali", "Nadia Shah", "Haris Ahmed", "Zubair Khan", "Sohail Raza", "Faisal Ali", "Amna Sheikh", "Tariq Aziz"];
const COMMENTS = {
  5: "Excellent service, very professional.", 4: "Good work, will visit again.",
  3: "Average experience, waiting time was long.", 2: "Not satisfied with the finish.", 1: "Very poor service, I will not return.",
};
const sentimentOf = (r) => (r >= 4 ? "POSITIVE" : r === 3 ? "NEUTRAL" : "NEGATIVE");

const seedTestSalons = async (status) => {
  const customers = [];
  for (const [i, name] of CUSTOMER_NAMES.entries()) customers.push(await newUser(name, `customer-${i + 1}`, ["CUSTOMER"]));

  const salons = [];
  let barberNo = 0;
  let no = 100;
  for (const [i, area] of Object.keys(AREAS).entries()) {
    no++;
    const type = ["MEN", "WOMEN", "UNISEX"][i % 3];
    const owner = await newOwner(`Test Owner ${"ABCDEFGH"[i]}`, `test-owner-${i + 1}`, no);
    const opened = dayOffset(-90);
    const branch = await Branch.create({
      ownerId: owner._id, name: `Trimly Test Salon ${area}`, address: `Test Plot ${i + 1}, ${area}, Karachi`, area, city: "Karachi",
      businessPhone: `0213000000${i}`, salonType: type, description: "Fictional salon used for testing Trimly features.",
      amenities: ["Air conditioning", "WiFi", "Parking"], location: { type: "Point", coordinates: jitter(AREAS[area]) },
      openingHours: openingHours(), policy: { allowBarberToggle: i % 2 === 0 }, isOpen: true, approvalStatus: "APPROVED",
      revision: 2, submittedAt: opened, submittedRevision: 2, reviewedAt: opened,
      reviewHistory: [{ revision: 2, decision: "APPROVED", reviewedAt: opened }], deletedAt: null,
    });
    const services = await addMenu(branch, owner, type);
    const barbers = [];
    for (let b = 0; b < 3; b++) {
      barbers.push(await addBarber(branch, BARBER_NAMES[barberNo], `test-barber-${++barberNo}`, type, opened));
    }
    salons.push({ branch, owner, services, barbers });
  }

  // Applications for the Super Admin screens.
  for (const [i, state] of ["PENDING", "PENDING", "REJECTED", "DRAFT"].entries()) {
    no++;
    const owner = await newOwner("Applicant Owner", `applicant-${i + 1}`, no, state === "DRAFT" ? "NOT_STARTED" : state);
    const area = Object.keys(AREAS)[i];
    const submitted = state === "DRAFT" ? null : dayOffset(-2 - i);
    const reason = "Map pin is not on the shop. Please correct it and resubmit.";
    await Branch.create({
      ownerId: owner._id, name: `Trimly Test Application ${i + 1}`, address: `Test Street ${i + 1}, ${area}`, area, city: "Karachi",
      salonType: "UNISEX", location: { type: "Point", coordinates: jitter(AREAS[area]) }, openingHours: openingHours(), policy: {},
      approvalStatus: state, revision: 2, submittedAt: submitted, submittedRevision: submitted ? 2 : null,
      reviewedAt: state === "REJECTED" ? dayOffset(-1) : null, rejectionReason: state === "REJECTED" ? reason : null,
      reviewHistory: state === "REJECTED" ? [{ revision: 2, decision: "REJECTED", reason, reviewedAt: dayOffset(-1) }] : undefined,
      deletedAt: null,
    });
  }

  // ---- bookings
  let code = 0;
  const makeBooking = async (salon, barber, customer, offsetDays, startMin, statusName, extra = {}) => {
    const service = extra.service || pick(salon.services);
    const total = service.price - (extra.loyaltyDiscountAmount || 0);
    const date = dayOffset(offsetDays);
    const inactive = ["CANCELLED", "REJECTED", "EXPIRED", "NO_SHOW"].includes(statusName);
    const { service: _s, ...rest } = extra;
    const doc = await Booking.create({
      appointmentCode: `TS${pad(++code, 5)}`, customerId: customer._id, barberId: barber.user._id, branchId: salon.branch._id,
      statusId: status("BOOKING", statusName), bookingDate: date, startTime: hhmm(startMin), endTime: hhmm(startMin + service.durationMinutes),
      services: [{ serviceId: service._id, name: service.name, price: service.price, originalPrice: service.price, discountPercentage: 0, durationMinutes: service.durationMinutes }],
      originalSubtotalAmount: service.price, subtotalAmount: service.price, totalAmount: total, depositAmount: Math.round(total * 0.3),
      isActive: !inactive, deletedAt: null, createdAt: new Date(date.getTime() - 2 * DAY), ...rest,
    });
    return doc;
  };

  const pay = (booking, kind, amount, state = "SUCCESS", extra = {}) =>
    Payment.create({
      bookingId: booking._id, statusId: status("PAYMENT", state), paymentGateway: kind === "REMAINING" ? "CASH" : pick(["JAZZCASH", "EASYPAISA"]),
      transactionId: `TXN-${booking.appointmentCode}-${kind}`, kind, amount, rawGatewayResponse: { seeded: true }, deletedAt: null, ...extra,
    });

  const completeBooking = async (salon, barber, customer, offsetDays, startMin, rating, extra = {}) => {
    const start = new Date(dayOffset(offsetDays).getTime() + (startMin - 300) * 60e3); // PKT = UTC+5
    const booking = await makeBooking(salon, barber, customer, offsetDays, startMin, "COMPLETED", {
      actualStartTime: start, actualEndTime: new Date(start.getTime() + 40 * 60e3), customerPresent: true, remainingPaid: true, remainingAmount: 0, ...extra,
    });
    await pay(booking, "DEPOSIT", booking.depositAmount);
    await pay(booking, "REMAINING", booking.totalAmount - booking.depositAmount);
    if (rating) {
      const when = new Date(start.getTime() + 2 * HOUR);
      await Review.create({
        bookingId: booking._id, customerId: customer._id, barberId: barber.user._id, branchId: salon.branch._id,
        rating, comment: COMMENTS[rating], aiSentiment: sentimentOf(rating), aiConfidence: 0.88, deletedAt: null, createdAt: when, updatedAt: when,
      });
    }
    return booking;
  };

  const risky = customers[10]; // no-shows and late cancellations -> HIGH risk
  for (const [s, salon] of salons.entries()) {
    const [a, b, c] = salon.barbers;
    const cust = (n) => customers[(s + n) % 10];

    // 8 weeks of history: the same weekday at 17:00 is busy, 11:00 is quiet (slot density).
    for (let week = 1; week <= 8; week++) {
      const offset = -7 * week + 1;
      const rating = [5, 4, 5, 3, 4, 5, 2, 4][(week + s) % 8];
      await completeBooking(salon, a, cust(week), offset, 17 * 60, rating);
      if (week === 3) await completeBooking(salon, a, cust(0), offset, 11 * 60, s === 0 ? 1 : 5);
      await completeBooking(salon, b, cust(week + 2), offset - 1, 12 * 60, week % 3 === 0 ? 0 : 4);
    }

    // Every other booking status.
    const hold = new Date(Date.now() + 7 * DAY);
    await makeBooking(salon, a, cust(1), 3, 10 * 60, "PENDING_BARBER", { holdExpiresAt: hold });
    await makeBooking(salon, a, cust(2), 3, 12 * 60, "PENDING_CUSTOMER", { holdExpiresAt: hold });
    const confirmed = await makeBooking(salon, b, cust(3), 2, 15 * 60, "CONFIRMED");
    await pay(confirmed, "DEPOSIT", confirmed.depositAmount);
    const inProgress = await makeBooking(salon, c, cust(4), 0, 13 * 60, "IN_PROGRESS", { actualStartTime: new Date(), customerPresent: true });
    await pay(inProgress, "DEPOSIT", inProgress.depositAmount);
    const resched = await makeBooking(salon, b, cust(5), 4, 11 * 60, "PENDING_CUSTOMER_RESCHEDULE", {
      rescheduleProposedDate: dayOffset(5), rescheduleProposedStartTime: "16:00", rescheduleProposedEndTime: "16:40", rescheduleReason: "Barber has an emergency.", holdExpiresAt: hold,
    });
    await pay(resched, "DEPOSIT", resched.depositAmount);
    const offPeak = await makeBooking(salon, c, cust(6), 1, 10 * 60 + 30, "PENDING_BARBER_APPROVAL", { isOffPeakBooking: true, holdExpiresAt: hold });
    await pay(offPeak, "DEPOSIT", offPeak.depositAmount);
    const cancelled = await makeBooking(salon, a, cust(7), -4, 15 * 60, "CANCELLED", { cancelReason: "Change of plans" });
    const cancelPay = await pay(cancelled, "DEPOSIT", cancelled.depositAmount);
    await Refund.create({ paymentId: cancelPay._id, bookingId: cancelled._id, statusId: status("REFUND", "PROCESSED"), amount: cancelPay.amount, reason: "Cancelled in time", refundTransactionId: `RF-${cancelled.appointmentCode}`, deletedAt: null });
    const rejected = await makeBooking(salon, c, cust(8), -3, 16 * 60, "REJECTED", { isOffPeakBooking: true, cancelReason: "Barber not available" });
    const rejectPay = await pay(rejected, "DEPOSIT", rejected.depositAmount);
    await Refund.create({ paymentId: rejectPay._id, bookingId: rejected._id, statusId: status("REFUND", "PENDING"), amount: rejectPay.amount, reason: "Off-peak request rejected", deletedAt: null });
    const expired = await makeBooking(salon, b, cust(9), -2, 18 * 60, "EXPIRED");
    await pay(expired, "DEPOSIT", expired.depositAmount, "FAILED");
    const waiting = await makeBooking(salon, c, cust(0), 6, 14 * 60, "PENDING_CUSTOMER", { holdExpiresAt: hold });
    await pay(waiting, "DEPOSIT", waiting.depositAmount, "PENDING");
    const noShow = await makeBooking(salon, b, risky, -5 - s, 16 * 60, "NO_SHOW", { customerPresent: false });
    await pay(noShow, "DEPOSIT", noShow.depositAmount, "SUCCESS", { forfeitedAt: dayOffset(-5 - s), forfeitReason: "NO_SHOW" });
    await makeBooking(salon, a, risky, 2 + s, 18 * 60, "CONFIRMED"); // shows the HIGH risk badge
    await makeBooking(salon, a, cust(3), 8, 11 * 60, "CONFIRMED", {
      substitutedFromBarberId: c.user._id, substitutedAt: new Date(), substituteReason: "Original barber on leave",
    });

    Object.assign(salon, { confirmed, resched, offPeak, cancelled, rejected, expired, noShow, inProgress });
  }
  console.log(`  test salons: ${salons.length}, bookings: ${code}`);
  return { salons, customers, risky, completeBooking, makeBooking };
};

const seedExtras = async (status, { salons, customers, completeBooking }) => {
  const stamp = new Date();
  for (const [s, salon] of salons.entries()) {
    const [a, b, c] = salon.barbers;
    const cust = (n) => customers[(s + n) % 10];
    const { branch, owner, services } = salon;

    // Waiting queue
    for (const [i, state] of ["WAITING", "PROMOTED", "EXPIRED"].entries()) {
      await BookingQueue.create({
        barberId: a.user._id, branchId: branch._id, customerId: cust(5 + i)._id,
        bookingDate: dayOffset(state === "EXPIRED" ? -1 : 3), startTime: "10:00", endTime: "10:40", serviceIds: [services[0]._id],
        statusId: status("QUEUE", state), position: i + 1, notifiedAt: state === "PROMOTED" ? stamp : null,
        promotedBookingId: state === "PROMOTED" ? salon.confirmed._id : null, deletedAt: null,
      });
    }

    // Breaks, leave, schedule change requests
    await BarberBreak.create({ barberProfileId: a.profile._id, breakDate: dayOffset(1), startTime: "16:00", endTime: "16:15", durationMinutes: 15, reason: "Tea break", deletedAt: null });
    await BarberLeave.create({ barberProfileId: c.profile._id, leaveDate: dayOffset(8), reason: "Family function", deletedAt: null });
    const request = [["PENDING_OWNER_APPROVAL", "PENDING"], ["FULLY_APPROVED", "APPROVED"], ["REJECTED", "REJECTED"], ["EXPIRED", "PENDING"]][s % 4];
    await ScheduleUpdateRequest.create({
      barberProfileId: b.profile._id, branchId: branch._id,
      requestedChanges: [{ dayOfWeek: "FRIDAY", startTime: "14:00", endTime: "21:00", isWorkingDay: true, statusId: status("SCHEDULE_DAY", request[1]) }],
      overallStatusId: status("SCHEDULE_REQUEST", request[0]), effectiveDate: dayOffset(request[0] === "EXPIRED" ? -3 : 10),
      reviewedBy: ["FULLY_APPROVED", "REJECTED"].includes(request[0]) ? owner._id : null,
      reviewedAt: ["FULLY_APPROVED", "REJECTED"].includes(request[0]) ? stamp : null, deletedAt: null,
    });

    // Price change and discounts
    const changed = services[1];
    await ServicePriceHistory.create({ serviceId: changed._id, oldPrice: changed.price, newPrice: changed.price + 200, changedBy: owner._id });
    await Service.updateOne({ _id: changed._id }, { $set: { price: changed.price + 200 } });
    const states = ["PENDING", "ACCEPTED", "IGNORED", "EXPIRED"];
    for (const [i, state] of states.entries()) {
      const date = isoDay(dayOffset(state === "EXPIRED" ? -3 : 2 + i));
      const suggestion = await DiscountSuggestion.create({
        branchId: branch._id, date, occupancyPercent: 11 + i * 6, bookedMinutes: 180 + i * 90, capacityMinutes: 1620,
        suggestedDiscountPercent: i === 0 ? 20 : i === 1 ? 15 : 10, status: state, decidedAt: ["ACCEPTED", "IGNORED"].includes(state) ? stamp : null,
      });
      if (state === "ACCEPTED") {
        const discount = await ServiceDiscount.create({ branchId: branch._id, appliesToAll: true, date, percent: 15, source: "SUGGESTION", suggestionId: suggestion._id, createdBy: owner._id });
        await DiscountSuggestion.updateOne({ _id: suggestion._id }, { $set: { discountId: discount._id } });
      }
    }
    await ServiceDiscount.create({ branchId: branch._id, serviceIds: [services[0]._id], date: isoDay(dayOffset(1)), startTime: "10:00", endTime: "13:00", percent: 10, source: "MANUAL", createdBy: owner._id });
    await ServiceDiscount.create({ branchId: branch._id, serviceIds: [services[2]._id], date: isoDay(dayOffset(5)), percent: 25, source: "MANUAL", status: "CANCELLED", cancelledAt: stamp, createdBy: owner._id });

    // Chats: one booking chat, one salon chat, one report
    const chats = [
      { type: "BOOKING", bookingId: salon.confirmed._id, customerId: salon.confirmed.customerId },
      { type: "SALON", bookingId: null, customerId: cust(1)._id },
    ];
    for (const [i, chat] of chats.entries()) {
      const conversation = await Conversation.create({ ...chat, branchId: branch._id, participants: [chat.customerId, owner._id], lastMessage: "Yes, you are welcome.", lastSequence: 2, customerReadSequence: 2, salonReadSequence: 2, deletedAt: null });
      await Message.create({ conversationId: conversation._id, senderId: chat.customerId, senderRole: "CUSTOMER", text: "Are you open this Sunday?", clientMessageId: `seed-${s}-${i}-1`, sequence: 1, isRead: true, deletedAt: null });
      const reply = await Message.create({ conversationId: conversation._id, senderId: owner._id, senderRole: "SALON_OWNER", text: "Yes, you are welcome.", clientMessageId: `seed-${s}-${i}-2`, sequence: 2, isRead: true, deletedAt: null });
      if (s === 0 && i === 1) await ChatReport.create({ conversationId: conversation._id, messageId: reply._id, reporterId: chat.customerId, reason: "Test report" });
    }

    // Favourites (collection and the lists on the user)
    for (const [itemType, itemId, field] of [["SALON", branch._id, "branches"], ["BARBER", a.user._id, "barbers"]]) {
      await Favorite.create({ customerId: cust(0)._id, itemId, itemType });
      await User.updateOne({ _id: cust(0)._id }, { $addToSet: { [`favorites.${field}`]: itemId } });
    }
  }

  // Loyalty: earn, redeem, adjust, expire
  const loyal = customers[0];
  const entry = (type, points, key, extra = {}) => LoyaltyEntry.create({ customerId: loyal._id, type, points, key, reason: `${type} (seed)`, ...extra });
  for (let visit = 1; visit <= 6; visit++) await entry("EARN", 100, `seed-earn-${visit}`, { visitNumber: visit });
  const quote = await LoyaltyQuote.create({
    customerId: loyal._id, selection: "seed-selection", points: 200, subtotal: 1800, discountAmount: 100, totalAmount: 1700,
    depositAmount: 510, policyVersion: "BR-5/1", expiresAt: new Date(Date.now() + 5 * 60e3), consumedAt: stamp,
  });
  const redeemed = await completeBooking(salons[1], salons[1].barbers[2], loyal, -9, 12 * 60, 5, {
    service: salons[1].services[0], loyaltyDiscountAmount: 100, loyaltyPointsRedeemed: 200, loyaltyQuoteId: quote._id,
  });
  await LoyaltyQuote.updateOne({ _id: quote._id }, { $set: { bookingId: redeemed._id } });
  await entry("REDEEM", -200, "seed-redeem-1", { bookingId: redeemed._id });
  await entry("ADJUST", 50, "seed-adjust-1");
  await entry("EXPIRE", -50, "seed-expire-1");
  await User.updateOne({ _id: loyal._id }, { $set: { loyaltyPoints: 400 } });

  // Notifications: every type, never in a state the cron job would send.
  const types = Notification.schema.path("type").enumValues;
  for (const [i, type] of types.entries()) {
    const salon = salons[i % salons.length];
    const booking = salon.confirmed;
    const title = type.toLowerCase().replaceAll("_", " ");
    const forOwner = type.startsWith("OWNER_") || type === "SUBSTITUTE_NEEDED";
    const forBarber = ["BOOKING_REQUEST", "OFF_PEAK_REQUEST", "BREAK_OVER", "BOOKING_ASSIGNED"].includes(type);
    const userId = forOwner ? salon.owner._id : forBarber ? booking.barberId : booking.customerId;
    await Notification.create({
      userId, bookingId: booking._id, type, title: title[0].toUpperCase() + title.slice(1), message: `Sample notification: ${title}.`,
      data: { bookingId: String(booking._id) }, status: "SENT", sentAt: stamp, isRead: i % 3 === 0, readAt: i % 3 === 0 ? stamp : null,
    });
  }

  for (const salon of salons) {
    await WhatsAppReminder.create({ bookingId: salon.confirmed._id, reminderType: "24H", scheduledAt: stamp, status: "SENT", attempts: 1, sentAt: stamp, messageId: `seed-wa-${salon.confirmed._id}`, deliveryStatus: "delivered" });
    await WhatsAppReminder.create({ bookingId: salon.cancelled._id, reminderType: "1H", scheduledAt: stamp, status: "CANCELLED", messageId: `seed-wa-c-${salon.cancelled._id}` });
  }

  for (const customer of customers.slice(0, 3)) {
    await AiHairstyleRequest.create({
      customerId: customer._id, inputImageUrl: "https://example.com/seed-face.jpg", detectedFaceShape: "Oval",
      recommendedStyles: [{ styleName: "Textured Crop", description: "Short textured top with faded sides.", imageUrl: "https://example.com/style.jpg" }],
      rawAiResponse: { seeded: true }, deletedAt: null,
    });
    await AuthToken.create({ userId: customer._id, refreshTokenHash: `seed-revoked-${customer._id}`, isRevoked: true, expiresAt: new Date(Date.now() + 30 * DAY), userAgent: "seed", ipAddress: "127.0.0.1", deletedAt: null });
  }

  // Ratings come only from the reviews above.
  for (const [field, apply] of [
    ["branchId", (id, set) => Branch.updateOne({ _id: id }, { $set: set })],
    ["barberId", (id, set) => BarberProfile.updateOne({ userId: id }, { $set: set })],
  ]) {
    const rows = await Review.aggregate([{ $match: { deletedAt: null } }, { $group: { _id: `$${field}`, avg: { $avg: "$rating" }, n: { $sum: 1 } } }]);
    for (const r of rows) await apply(r._id, { avgRating: Math.round(r.avg * 10) / 10, ratingCount: r.n });
  }
};

// ---------------------------------------------------------------- run
const run = async () => {
  if (/^trimly_dev$/i.test(DB_NAME)) throw new Error("Refusing to seed or reset trimly_dev.");
  await mongoose.connect(process.env.MONGO_URI, { dbName: DB_NAME });
  console.log(`Database: ${mongoose.connection.db.databaseName}`);

  if (process.argv.includes("--reset")) {
    await mongoose.connection.db.dropDatabase();
    console.log("Dropped the old contents.");
  } else if (await Branch.countDocuments()) {
    throw new Error("This database already has salons. Use --reset to rebuild it.");
  }

  for (const model of Object.values(mongoose.models)) await model.createIndexes();
  hash = await bcrypt.hash(PASSWORD, 10);
  const status = await loadStatuses();

  await seedRealSalons();
  const test = await seedTestSalons(status);
  await seedExtras(status, test);

  console.log("\nDocuments per collection:");
  for (const model of Object.values(mongoose.models)) {
    console.log(`  ${model.modelName.padEnd(24)} ${await model.countDocuments()}`);
  }
  console.log(`\nDone. Accounts end with ${DOMAIN}, password ${PASSWORD}. Create an admin with: npm run create-admin`);
};

try {
  await run();
} catch (error) {
  console.error("SEED FAILED:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
