// Loads the Trimly production database with real Karachi salons.
//
//   node scripts/seedProductionData.js            add the salons (refuses if already seeded)
//   node scripts/seedProductionData.js --reset    remove everything this script (or its earlier
//                                                 version) created, then add them again
//
// --reset never touches admins or accounts people registered themselves.
// The connection comes from MONGO_URI; the database is SEED_DB_NAME (default "trimly_prod").
//
// WHAT IS REAL: salon names, addresses and phone numbers, taken from public web pages.
// WHAT IS NOT: owners, barbers, services, prices, hours and map pins are placeholder values
// until each salon confirms them. Bookings, payments, reviews, chats etc. are invented
// SAMPLE data (reviews and chats are prefixed "[Sample]").
// Seeded accounts use @trimly.example.com (a reserved domain: mail can never reach a stranger)
// and 0390 phone numbers. The list of logins is written to ../CREDENTIALS.md.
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
const PASSWORD = "Trimly@2026";
const DOMAIN = "@trimly.example.com";
const SEEDED_EMAIL = /@(trimly\.example\.com|trimly-seed\.com)$/;
const DAY = 24 * 3600e3;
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
  "Gulshan-e-Maymar": [67.1300, 25.0150],
  Clifton: [67.0300, 24.8130],
  PECHS: [67.0660, 24.8680],
  Nazimabad: [67.0330, 24.9110],
  Malir: [67.1980, 24.8930],
};

// [name, area, address, phone, type, [lng, lat]?]
const REAL_SALONS = [
  ["Lavish Men's Salon", "Korangi", "House 9, Sector 35-D, Opposite Memon Institute, Korangi No. 5", "03364440120", "MEN"],
  ["Al Nasir Salon", "Korangi", "Shop 359, Main Street, Korangi Crossing Road, Bhittai Colony", "03036769828", "MEN"],
  ["Barberians Men's Salon", "North Nazimabad", "Plot A86, Block J, Near Rainbow Bakery, North Nazimabad", "03333270806", "MEN"],
  ["NZ Gents Men's Salon", "North Nazimabad", "B-310, Block L, North Nazimabad", "03312224808", "MEN"],
  ["Hair Inn", "North Nazimabad", "Plot SB 4, Block K, North Nazimabad", "03363482011", "MEN"],
  ["Lavish Men's Saloon North Nazimabad", "North Nazimabad", "B-184, Block L, Near Karachi Dental College", "03364440083", "MEN"],
  ["TBS The Barber Shop Block 5", "NIPA", "Shop 58, Noman Center, Rashid Minhas Road, Block 5, Gulshan-e-Iqbal", "03368538176", "MEN"],
  ["Axe Men Salon", "NIPA", "Block 7, Gulshan-e-Iqbal", "03218962377", "MEN"],
  ["Majestic Hair Salon for Men", "NIPA", "R-102, Ground Floor, Block 6, Gulshan-e-Iqbal", "", "MEN"],
  ["Club Monaco Premium Men's Salon & Spa", "NIPA", "R-58, Block 6, KDA Scheme 24, Gulshan-e-Iqbal", "", "MEN"],
  ["Royal Men's Salon", "Gulistan-e-Johar", "Johar Mor, Gulistan-e-Johar", "03022001366", "MEN"],
  ["TBS The Barber Shop Johar", "Gulistan-e-Johar", "29 Empire Centre, Block B, Gulistan-e-Johar", "03368538176", "MEN"],
  ["Lavish Men's Saloon Mosmiyat", "Gulistan-e-Johar", "A-5, Block 4, Gulistan-e-Johar", "03364440061", "MEN"],
  ["Jstyle Men's Salon", "DHA", "Shop 02, Plot 14-C, Rahat Commercial Lane 1, DHA Phase 6", "03700150168", "MEN"],
  ["Asian Men Salon", "DHA", "C-44, Badar Commercial, DHA Phase 5", "02135161373", "MEN"],
  ["N-Gents", "DHA", "48-C, Lane 9, Bukhari Commercial, DHA Phase 6", "", "MEN"],
  ["The Men's Salon by Peng", "DHA", "27-C, Tauheed Commercial Area, DHA Phase 5", "02135867636", "MEN"],
  ["Al Habib Hair Saloon", "Garden", "Lawrence Plaza, Bhatti Compound, Garden West", "", "MEN"],
  ["Barba Salon North Nazimabad", "North Nazimabad", "Shop 12, Rainbow Apartment, Block M, North Nazimabad", "03228289954", "MEN"],
  ["Axe Men Salon Block K", "North Nazimabad", "Shop 4, Al Rafiq Heights, Block K, North Nazimabad", "03218962377", "MEN"],
  ["Axe Men Salon Block E", "North Nazimabad", "Suleman Plaza, Block E, North Nazimabad", "", "MEN"],
  ["Barba Salon Maymar", "Gulshan-e-Maymar", "Shop 14, Hunain Habitat, Sector Y-4, Gulshan-e-Maymar", "03228289954", "MEN"],
  ["Shab's Hair Studio", "Gulshan-e-Iqbal", "Plot A-306, Justice S.A. Rabbani Road, Block 3, Gulshan-e-Iqbal", "02134979561", "MEN"],
  ["Lavish Men's Salon Gulshan", "Gulshan-e-Iqbal", "C-26/1, Block 10-A, Main Rashid Minhas Road", "03362777424", "MEN"],
  ["Shobi's Men Salon Gulshan", "Gulshan-e-Iqbal", "Shop A16, Gallant Summit, University Road, Block 2, Gulshan-e-Iqbal", "", "MEN"],
  ["The Gentlemen's Lounge Salon", "Gulshan-e-Iqbal", "Block 2, Gulshan-e-Iqbal", "03344765666", "MEN"],
  ["The Barber's Cafe Johar", "Gulistan-e-Johar", "Shop 2, Friends Tower, Block 10, Gulistan-e-Johar", "03071110822", "MEN"],
  ["The Barber Salon by Younus", "Gulistan-e-Johar", "Shop G-2A, Glamour IT Mall, Block 1, Gulistan-e-Johar", "", "MEN"],
  ["Groomify The Men's Salon", "Gulistan-e-Johar", "B4, Bombiya Arcade, Block 12, Gulistan-e-Johar", "", "MEN"],
  ["SK Men's Salon", "Gulistan-e-Johar", "A-2, Gray Height, Block 12, Near Rado Bakery, Gulistan-e-Johar", "03052986180", "MEN"],
  ["Sharjah Men's Salon", "Gulistan-e-Johar", "Baitul Hina, Rabia City, Gulistan-e-Johar", "03213261713", "MEN"],
  ["Xpert Men Salon", "Gulistan-e-Johar", "Shop 40, Safari Omega View Apartment, Block 13, Gulistan-e-Johar", "", "MEN"],
  ["Genesis Salon for Men", "DHA", "Plot 4C, 10th Zamzama Commercial, DHA Phase 5", "03330245998", "MEN"],
  ["Clippers Men's Salon", "DHA", "22-C, Stadium Lane 1, Khadda Market, DHA Phase 5", "02135847807", "MEN"],
  ["Orison Mens Salon", "DHA", "Shop 1, 35/C, Stadium Lane, Khadda Market, DHA Phase 5", "03002810649", "MEN"],
  ["D-Gents Zamzama", "DHA", "Plot 1-C, 6th Commercial Lane, Zamzama, DHA Phase 5", "02138922863", "MEN"],
  ["Ilyas Salon Bukhari", "DHA", "Plot 40-C, Lane 9, Bukhari Commercial, DHA Phase 6", "03476510010", "MEN"],
  ["Ilyas Salon Jami", "DHA", "6-C, Street 11, 2nd Jami Commercial, DHA Phase 7", "03476510010", "MEN"],
  ["Lavish Men's Salon DHA", "DHA", "Rahat Commercial Lane 3, DHA", "03365244452", "MEN"],
  ["N-Gents Clifton", "Clifton", "F-50, E Street, Block 4, Clifton", "02135835994", "MEN"],
  ["Ilyas Salon Clifton", "Clifton", "Plot F-39, Block 4, Clifton", "03476510010", "MEN"],
  ["N-Gents KDA", "PECHS", "101/B, Tipu Sultan Road, MACHS", "02111622452", "MEN"],
  ["The Men's Salon by Peng KDA", "PECHS", "Plot D-25/1, KDA, Mohammad Ali Cooperative Society", "", "MEN"],
  ["S Gents Salon", "PECHS", "Shop 9, Liberty Square, 180-A, Block 2, PECHS", "03012627257", "MEN"],
  ["Rose Men Tariq Road", "PECHS", "124/U, Block 2, Tariq Road, PECHS", "02134774090", "MEN"],
  ["Kashee's Men's Salon", "PECHS", "124-C, Al-Imran Centre, Main Tariq Road, Block 2, PECHS", "02134322635", "MEN"],
  ["Hair Salon for Men Tariq Road", "PECHS", "665-C, Central Commercial Area, Tariq Road, Block 2, PECHS", "02135315135", "MEN"],
  ["The Barber's Cafe Sharafabad", "PECHS", "Shop 4, Crystal Homes, BMCHS Road 4, Sharafabad", "03333839386", "MEN"],
  ["Rose Men Saloon Nazimabad", "Nazimabad", "2-B-10, Al-Hamra Markaz, Nazimabad No. 2", "02136623233", "MEN"],
  ["Shobi's Men Salon Hussainabad", "Nazimabad", "Shop 1, Plot R-310, Block 2, FB Area, Hussainabad", "", "MEN"],
  ["D-Gents Korangi", "Korangi", "House 8, Sector 35-D, Korangi No. 5 Road", "", "MEN"],
  ["Scissors Men Salon", "Korangi", "Near Fisherman Chowrangi, Korangi 2.5", "03352425738", "MEN"],
  ["AT Men's Saloon", "Korangi", "2nd Street, Bhutta Colony, Korangi Creek", "03022620166", "MEN"],
  ["MAK Men Salon", "Malir", "Shop A-4, Saudabad Square, Malir", "", "MEN"],
  ["Lavish Men's Salon Malir Halt", "Malir", "Opposite Printing Press, Malir Halt", "03363155531", "MEN"],
];

// [category, service, price, minutes]
const MENU = {
  MEN: [["Hair", "Classic Haircut", 700, 30], ["Hair", "Fade and Style", 900, 40], ["Beard", "Beard Trim", 400, 20], ["Hair", "Haircut and Beard Combo", 1100, 50], ["Skin", "Men Facial", 1800, 45]],
};

const MALE = ["Ahmed", "Ali", "Usman", "Bilal", "Hamza", "Faisal", "Imran", "Kamran", "Nadeem", "Salman", "Waqas", "Adeel", "Danish", "Farhan", "Junaid", "Rizwan", "Shahid", "Talha", "Yasir", "Zubair", "Asad", "Haris", "Owais", "Sohail", "Tariq", "Saad", "Daniyal", "Shoaib", "Arsalan", "Noman"];
const FEMALE = ["Ayesha", "Sana", "Hina", "Maria", "Nida", "Sadia", "Farah", "Iqra", "Mehwish", "Rabia", "Amna", "Komal", "Zainab", "Mariam", "Sidra", "Kiran", "Fizza", "Anum", "Bushra", "Saima", "Nimra", "Hira", "Sobia", "Uzma", "Rimsha"];
const LAST = ["Khan", "Ahmed", "Siddiqui", "Qureshi", "Ansari", "Memon", "Baig", "Sheikh", "Malik", "Raza", "Hussain", "Shah", "Jafri", "Farooqui", "Abbasi", "Rizvi", "Soomro", "Chaudhry", "Mirza", "Zaidi"];

let seed = 20261224;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const pad = (n, l) => String(n).padStart(l, "0");

const usedNames = new Set();
const personName = (gender) => {
  for (;;) {
    const name = `${pick(gender === "F" ? FEMALE : MALE)} ${pick(LAST)}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
  }
};

let phoneNo = 0;
let hash;
const credentials = [];
const customers = [];
const newUser = async (name, roles, extra = {}) => {
  const email = `${name.toLowerCase().replaceAll(" ", ".")}${DOMAIN}`;
  let phone;
  do phone = `0390${pad(++phoneNo, 7)}`;
  while (await User.exists({ phone, deletedAt: null }));
  return User.create({ name, email, phone, password: hash, roles, isVerified: true, deletedAt: null, ...extra });
};

const openingHours = () =>
  WEEK_DAYS.map((dayOfWeek) =>
    dayOfWeek === "SUNDAY"
      ? { dayOfWeek, openTime: "12:00", closeTime: "20:00", isClosed: false }
      : { dayOfWeek, openTime: "10:00", closeTime: "21:00", isClosed: false },
  );

const jitter = ([lng, lat]) => [+(lng + (rnd() - 0.5) * 0.008).toFixed(6), +(lat + (rnd() - 0.5) * 0.008).toFixed(6)];

// Removes only what the seed created, found through the seeded accounts.
const removeSeeded = async () => {
  const ids = (query) => query.then((docs) => docs.map((d) => d._id));
  const users = await ids(User.find({ email: SEEDED_EMAIL }).select("_id"));
  const branches = await ids(Branch.find({ ownerId: { $in: users } }).select("_id"));
  const profiles = await ids(BarberProfile.find({ userId: { $in: users } }).select("_id"));
  const services = await ids(Service.find({ branchId: { $in: branches } }).select("_id"));
  const mine = { $or: [{ branchId: { $in: branches } }, { customerId: { $in: users } }] };
  const bookings = await ids(Booking.find(mine).select("_id"));
  const chats = await ids(Conversation.find(mine).select("_id"));
  const byBooking = { bookingId: { $in: bookings } };
  const byProfile = { barberProfileId: { $in: profiles } };
  const byBranch = { branchId: { $in: branches } };

  for (const [model, filter] of [
    [Message, { conversationId: { $in: chats } }], [ChatReport, { conversationId: { $in: chats } }], [Conversation, { _id: { $in: chats } }],
    [Payment, byBooking], [Refund, byBooking], [WhatsAppReminder, byBooking],
    [Notification, { $or: [byBooking, { userId: { $in: users } }] }],
    [Review, mine], [BookingQueue, mine], [Booking, { _id: { $in: bookings } }],
    [LoyaltyEntry, { customerId: { $in: users } }], [LoyaltyQuote, { customerId: { $in: users } }],
    [Favorite, { $or: [{ customerId: { $in: users } }, { itemId: { $in: [...branches, ...users] } }] }],
    [AiHairstyleRequest, { customerId: { $in: users } }], [AuthToken, { userId: { $in: users } }],
    [BarberSchedule, byProfile], [BarberBreak, byProfile], [BarberLeave, byProfile], [ScheduleUpdateRequest, byProfile],
    [BarberProfile, { _id: { $in: profiles } }],
    [ServicePriceHistory, { serviceId: { $in: services } }], [ServiceDiscount, byBranch], [DiscountSuggestion, byBranch],
    [Service, byBranch], [Category, byBranch], [Branch, { _id: { $in: branches } }], [User, { _id: { $in: users } }],
  ]) await model.deleteMany(filter);

  await User.updateMany({}, { $pull: { "favorites.branches": { $in: branches }, "favorites.barbers": { $in: users } } });
  console.log(`Removed earlier seeded data: ${branches.length} salons, ${users.length} accounts, ${bookings.length} bookings.`);
};

const addSalon = async ([name, area, address, phone, type, exact], no) => {
  const listedAt = new Date(Date.now() - 30 * DAY);
  const ownerName = personName("M");
  const owner = await newUser(ownerName, ["SALON_OWNER"], {
    cnic: `42101-90${pad(no, 5)}-${no % 10}`, salonApproval: { status: "APPROVED" },
  });
  const branch = await Branch.create({
    ownerId: owner._id, name, address: `${address}, Karachi`, area, city: "Karachi",
    businessPhone: phone || undefined, salonType: type,
    description: `${name}, ${area}, Karachi. Please confirm prices and timings with the salon.`,
    amenities: ["Air conditioning"], location: { type: "Point", coordinates: exact || jitter(AREAS[area]) },
    openingHours: openingHours(), policy: {}, isOpen: true, approvalStatus: "APPROVED", revision: 1,
    submittedAt: listedAt, submittedRevision: 1, reviewedAt: listedAt, avgRating: 0, ratingCount: 0, deletedAt: null,
  });

  const categories = {};
  const services = [];
  for (const [cat, serviceName, price, minutes] of MENU[type]) {
    categories[cat] ||= await Category.create({ branchId: branch._id, name: cat, description: `${cat} services`, isActive: true, deletedAt: null });
    const service = await Service.create({
      branchId: branch._id, categoryId: categories[cat]._id, name: serviceName, description: `${serviceName} at ${name}`,
      price, durationMinutes: minutes, isActive: true, deletedAt: null,
    });
    services.push(service);
    await ServicePriceHistory.create({ serviceId: service._id, oldPrice: 0, newPrice: price, changedBy: owner._id });
  }

  const genders = ["M", "M"];
  const barbers = [];
  const profiles = [];
  for (const gender of genders) {
    const user = await newUser(personName(gender), ["BARBER"]);
    const profile = await BarberProfile.create({
      userId: user._id, currentBranchId: branch._id,
      employmentHistory: [{ branchId: branch._id, joinedAt: listedAt, leftAt: null }],
      bio: `${3 + Math.floor(rnd() * 8)} years of experience.`, specialties: MENU[type].slice(0, 3).map((m) => m[1]),
      isAvailable: true, deletedAt: null,
    });
    await BarberSchedule.insertMany(
      WEEK_DAYS.map((d) => ({
        barberProfileId: profile._id, dayOfWeek: d, startTime: "10:00", endTime: "20:00",
        breakStart: "14:00", breakEnd: "15:00", isWorkingDay: d !== "SUNDAY", deletedAt: null,
      })),
    );
    barbers.push(user);
    profiles.push(profile);
  }
  credentials.push({ name, area, owner, barbers, profiles, services, branch });
};

// ---------------------------------------------------------------- sample activity
// Invented records so every collection has data to develop against. Reviews, chats and
// reports are prefixed "[Sample]" because they hang off real businesses. Run --reset
// (or delete them) before any real user sees this database.
const REVIEWS = [[5, "Excellent service."], [4, "Good work, will visit again."], [5, "Very clean and professional."], [4, "Happy with the cut."], [3, "Okay, but I had to wait."]];

const seedSampleActivity = async () => {
  const statusDocs = await Status.find().lean();
  const status = (type, name) => {
    const found = statusDocs.find((d) => d.type === type && d.name === name);
    if (!found) throw new Error(`Missing status ${type}:${name}`);
    return found._id;
  };
  const stamp = new Date();
  const today = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(stamp)}T00:00:00.000Z`);
  const day = (n) => new Date(today.getTime() + n * DAY);
  const iso = (n) => day(n).toISOString().slice(0, 10);
  const nextYear = new Date(Date.now() + 365 * DAY);
  const hhmm = (m) => `${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`;

  usedNames.add("Ahmed Raza");
  for (let i = 0; i < 60; i++) {
    customers.push(await newUser(i === 0 ? "Ahmed Raza" : personName("M"), ["CUSTOMER"]));
  }

  let code = 0;
  const salons = credentials;
  for (const [s, salon] of salons.entries()) {
    const { branch, owner, barbers, profiles, services } = salon;
    const [a, b] = barbers;
    const cust = (n) => customers[(s + n) % customers.length];

    const book = async (customer, barber, offset, start, name, extra = {}) => {
      const service = services[(s + code) % services.length];
      return Booking.create({
        appointmentCode: `TR${pad(++code, 5)}`, customerId: customer._id, barberId: barber._id, branchId: branch._id,
        statusId: status("BOOKING", name), bookingDate: day(offset), startTime: hhmm(start), endTime: hhmm(start + service.durationMinutes),
        services: [{ serviceId: service._id, name: service.name, price: service.price, originalPrice: service.price, discountPercentage: 0, durationMinutes: service.durationMinutes }],
        originalSubtotalAmount: service.price, subtotalAmount: service.price, totalAmount: service.price, depositAmount: Math.round(service.price * 0.3),
        isActive: !["CANCELLED", "REJECTED", "EXPIRED", "NO_SHOW"].includes(name), deletedAt: null, createdAt: new Date(day(offset).getTime() - 2 * DAY), ...extra,
      });
    };
    const pay = (booking, kind, amount, extra = {}) =>
      Payment.create({
        bookingId: booking._id, statusId: status("PAYMENT", "SUCCESS"), paymentGateway: kind === "REMAINING" ? "CASH" : s % 2 ? "JAZZCASH" : "EASYPAISA",
        transactionId: `SAMPLE-${booking.appointmentCode}-${kind}`, kind, amount, rawGatewayResponse: { sample: true }, deletedAt: null, ...extra,
      });

    // Three finished visits with reviews.
    let lastDone;
    for (let visit = 0; visit < 3; visit++) {
      const offset = -(3 + visit * 7 + (s % 5));
      const barber = visit === 1 ? b : a;
      const customer = cust(visit);
      const startedAt = new Date(day(offset).getTime() + (17 - 5) * 3600e3);
      lastDone = await book(customer, barber, offset, 17 * 60, "COMPLETED", {
        actualStartTime: startedAt, actualEndTime: new Date(startedAt.getTime() + 40 * 60e3), customerPresent: true, remainingPaid: true, remainingAmount: 0,
      });
      await pay(lastDone, "DEPOSIT", lastDone.depositAmount);
      await pay(lastDone, "REMAINING", lastDone.totalAmount - lastDone.depositAmount);
      const [rating, comment] = REVIEWS[(s + visit) % REVIEWS.length];
      await Review.create({
        bookingId: lastDone._id, customerId: customer._id, barberId: barber._id, branchId: branch._id, rating, comment: `[Sample] ${comment}`,
        aiSentiment: rating >= 4 ? "POSITIVE" : "NEUTRAL", aiConfidence: 0.85, deletedAt: null,
      });
    }

    const upcoming = await book(cust(3), a, 2, 15 * 60, "CONFIRMED");
    await pay(upcoming, "DEPOSIT", upcoming.depositAmount);
    const cancelled = await book(cust(4), b, -2, 12 * 60, "CANCELLED", { cancelReason: "Change of plans" });
    const cancelPay = await pay(cancelled, "DEPOSIT", cancelled.depositAmount);
    await Refund.create({
      paymentId: cancelPay._id, bookingId: cancelled._id, statusId: status("REFUND", "PROCESSED"), amount: cancelPay.amount,
      reason: "Cancelled in time", refundTransactionId: `SAMPLE-RF-${cancelled.appointmentCode}`, deletedAt: null,
    });
    const hold = new Date(Date.now() + 7 * DAY);
    const other = ["PENDING_BARBER", "PENDING_CUSTOMER", "PENDING_BARBER_APPROVAL", "PENDING_CUSTOMER_RESCHEDULE", "IN_PROGRESS", "NO_SHOW", "REJECTED", "EXPIRED"][s % 8];
    await book(cust(5), b, ["NO_SHOW", "REJECTED", "EXPIRED"].includes(other) ? -4 : other === "IN_PROGRESS" ? 0 : 4, 11 * 60, other, {
      holdExpiresAt: other.startsWith("PENDING") ? hold : undefined, isOffPeakBooking: other === "PENDING_BARBER_APPROVAL",
      ...(other === "PENDING_CUSTOMER_RESCHEDULE" ? { rescheduleProposedDate: day(5), rescheduleProposedStartTime: "16:00", rescheduleProposedEndTime: "16:40", rescheduleReason: "Barber has an emergency." } : {}),
    });

    await BookingQueue.create({
      barberId: a._id, branchId: branch._id, customerId: cust(6)._id, bookingDate: day(3), startTime: "10:00", endTime: "10:40",
      serviceIds: [services[0]._id], statusId: status("QUEUE", ["WAITING", "PROMOTED", "EXPIRED"][s % 3]), position: 1, deletedAt: null,
    });
    await BarberBreak.create({ barberProfileId: profiles[0]._id, breakDate: day(1), startTime: "16:00", endTime: "16:15", durationMinutes: 15, reason: "Tea break", deletedAt: null });
    await BarberLeave.create({ barberProfileId: profiles[1]._id, leaveDate: day(10), reason: "Personal work", deletedAt: null });
    const [overall, dayState] = [["PENDING_OWNER_APPROVAL", "PENDING"], ["FULLY_APPROVED", "APPROVED"], ["REJECTED", "REJECTED"]][s % 3];
    await ScheduleUpdateRequest.create({
      barberProfileId: profiles[1]._id, branchId: branch._id,
      requestedChanges: [{ dayOfWeek: "FRIDAY", startTime: "14:00", endTime: "21:00", isWorkingDay: true, statusId: status("SCHEDULE_DAY", dayState) }],
      overallStatusId: status("SCHEDULE_REQUEST", overall), effectiveDate: day(10),
      reviewedBy: overall === "PENDING_OWNER_APPROVAL" ? null : owner._id, reviewedAt: overall === "PENDING_OWNER_APPROVAL" ? null : stamp, deletedAt: null,
    });

    await DiscountSuggestion.create({
      branchId: branch._id, date: iso(3), occupancyPercent: 12 + (s % 20), bookedMinutes: 150, capacityMinutes: 1080,
      suggestedDiscountPercent: 15, status: "PENDING", decidedAt: null,
    });
    await ServiceDiscount.create({ branchId: branch._id, serviceIds: [services[0]._id], date: iso(1 + (s % 6)), startTime: "10:00", endTime: "13:00", percent: 10, source: "MANUAL", createdBy: owner._id });

    const conversation = await Conversation.create({
      type: "SALON", bookingId: null, customerId: cust(0)._id, branchId: branch._id, participants: [cust(0)._id, owner._id],
      lastMessage: "[Sample] Yes, you are welcome.", lastSequence: 2, customerReadSequence: 2, salonReadSequence: 2, deletedAt: null,
    });
    await Message.create({ conversationId: conversation._id, senderId: cust(0)._id, senderRole: "CUSTOMER", text: "[Sample] Are you open this Sunday?", clientMessageId: `sample-${s}-1`, sequence: 1, isRead: true, deletedAt: null });
    const reply = await Message.create({ conversationId: conversation._id, senderId: owner._id, senderRole: "SALON_OWNER", text: "[Sample] Yes, you are welcome.", clientMessageId: `sample-${s}-2`, sequence: 2, isRead: true, deletedAt: null });
    await ChatReport.create({ conversationId: conversation._id, messageId: reply._id, reporterId: cust(0)._id, reason: "[Sample] test report" });

    await Favorite.create({ customerId: cust(0)._id, itemId: branch._id, itemType: "SALON" });
    await User.updateOne({ _id: cust(0)._id }, { $addToSet: { "favorites.branches": branch._id } });

    // Never left in a state a background job would send.
    await Notification.create({
      userId: upcoming.customerId, bookingId: upcoming._id, type: "BOOKING_CONFIRMED", title: "Booking confirmed",
      message: `Your booking at ${branch.name} is confirmed.`, data: { bookingId: String(upcoming._id) }, status: "SENT", sentAt: stamp, isRead: false,
    });
    await WhatsAppReminder.create({
      bookingId: upcoming._id, reminderType: "24H", scheduledAt: stamp, status: "SENT", attempts: 1, sentAt: stamp,
      messageId: `sample-wa-${upcoming._id}`, deliveryStatus: "delivered",
    });
  }

  for (const [i, customer] of customers.entries()) {
    await LoyaltyEntry.create({ customerId: customer._id, type: "EARN", points: 100, key: `sample-earn-${i}`, reason: "Sample visit", visitNumber: 1 });
    await User.updateOne({ _id: customer._id }, { $set: { loyaltyPoints: 100 } });
    await LoyaltyQuote.create({
      customerId: customer._id, selection: "sample", points: 100, subtotal: 700, discountAmount: 50, totalAmount: 650, depositAmount: 195,
      policyVersion: "BR-5/1", expiresAt: nextYear, consumedAt: stamp,
    });
    await AiHairstyleRequest.create({
      customerId: customer._id, inputImageUrl: "https://example.com/sample-face.jpg", detectedFaceShape: ["Oval", "Round", "Square"][i % 3],
      recommendedStyles: [{ styleName: "Textured Crop", description: "Short textured top with faded sides.", imageUrl: "https://example.com/sample-style.jpg" }],
      rawAiResponse: { sample: true }, deletedAt: null,
    });
    await AuthToken.create({ userId: customer._id, refreshTokenHash: `sample-revoked-${customer._id}`, isRevoked: true, expiresAt: nextYear, userAgent: "sample", ipAddress: "127.0.0.1", deletedAt: null });
  }

  // Ratings come from the sample reviews above.
  for (const [field, apply] of [
    ["branchId", (id, set) => Branch.updateOne({ _id: id }, { $set: set })],
    ["barberId", (id, set) => BarberProfile.updateOne({ userId: id }, { $set: set })],
  ]) {
    const rows = await Review.aggregate([{ $match: { deletedAt: null } }, { $group: { _id: `$${field}`, avg: { $avg: "$rating" }, n: { $sum: 1 } } }]);
    for (const r of rows) await apply(r._id, { avgRating: Math.round(r.avg * 10) / 10, ratingCount: r.n });
  }
};

const writeCredentials = () => {
  const row = (role, u) => `| ${role} | ${u.name} | ${u.email} | ${u.phone} | ${PASSWORD} |`;
  const blocks = credentials.map(({ name, area, owner, barbers }) =>
    [`## ${name}`, `Area: ${area}`, "", "| Role | Name | Email | Phone | Password |", "| --- | --- | --- | --- | --- |",
      row("Owner", owner), ...barbers.map((b) => row("Barber", b)), ""].join("\n"),
  );
  const intro = [`# Trimly salon logins (database: ${DB_NAME})`, "",
    "Placeholder accounts until each salon takes over its own. Do not commit or share this file.",
    "The super admin account is the one you created with `npm run create-admin`.", ""].join("\n");
  fs.writeFileSync(new URL("../../CREDENTIALS.md", import.meta.url), `${intro}\n${blocks.join("\n")}\n## Customers\n\n| Role | Name | Email | Phone | Password |\n| --- | --- | --- | --- | --- |\n${customers.map((c) => row("Customer", c)).join("\n")}\n`);
};

const run = async () => {
  if (/^trimly_dev$/i.test(DB_NAME)) throw new Error("Refusing to seed or reset trimly_dev.");
  await mongoose.connect(process.env.MONGO_URI, { dbName: DB_NAME });
  console.log(`Database: ${mongoose.connection.db.databaseName}`);

  if (process.argv.includes("--reset")) await removeSeeded();
  else if (await User.exists({ email: SEEDED_EMAIL })) throw new Error("Already seeded. Use --reset to rebuild.");

  for (const model of Object.values(mongoose.models)) await model.createIndexes();

  // Booking statuses etc. (same list as scripts/seedStatuses.js, without its deletes).
  const source = fs.readFileSync(new URL("./seedStatuses.js", import.meta.url), "utf8");
  const list = new Function(`return ${source.match(/const statuses = (\[[\s\S]*?\n\]);/)[1]}`)();
  for (const s of list) await Status.updateOne({ name: s.name, type: s.type }, { $setOnInsert: s }, { upsert: true });

  hash = await bcrypt.hash(PASSWORD, 10);
  for (const [index, salon] of REAL_SALONS.entries()) {
    await addSalon(salon, index + 1);
    if ((index + 1) % 10 === 0) console.log(`  salons: ${index + 1}/${REAL_SALONS.length}`);
  }
  await seedSampleActivity();
  writeCredentials();
  console.log(`Done: ${credentials.length} salons. Logins are in CREDENTIALS.md (password ${PASSWORD}).`);
};

try {
  await run();
} catch (error) {
  console.error("SEED FAILED:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
