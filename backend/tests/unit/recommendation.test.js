import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";

import User from "../../model/userModel.js";
import Branch from "../../model/branchModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import Category from "../../model/categoryModel.js";
import Service from "../../model/serviceModel.js";
import ServiceDiscount from "../../model/serviceDiscountModel.js";
import Booking from "../../model/bookingModel.js";
import Review from "../../model/reviewModel.js";
import Status from "../../model/statusModel.js";

process.env.JWT_ACCESS_SECRET = "recommendation-test-secret";

const { default: customerRoute } = await import("../../route/customerRoute.js");
const {
  bayesianRating,
  sentimentValue,
  popularityValue,
  affinityValue,
} = await import("../../services/customer/recommendationService.js");

// ─────────────────────────────────────────────
// HTTP harness (same router/middleware as production)
// ─────────────────────────────────────────────

let server;
let baseUrl;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use("/api/customer", customerRoute);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

const tokenFor = (user) =>
  jwt.sign(
    { id: String(user._id), email: user.email, roles: user.roles },
    process.env.JWT_ACCESS_SECRET,
  );

const get = async (path, user) => {
  const res = await fetch(`${baseUrl}/api/customer${path}`, {
    headers: user ? { Authorization: `Bearer ${tokenFor(user)}` } : {},
  });
  return { status: res.status, body: await res.json() };
};

// ─────────────────────────────────────────────
// DATA HELPERS
// ─────────────────────────────────────────────

let phoneSeq = 0;
const makeUser = (name, roles = ["CUSTOMER"]) => {
  phoneSeq += 1;
  return User.create({
    name,
    email: `${name.toLowerCase().replace(/\s/g, "")}${phoneSeq}@test.com`,
    phone: `0300${String(1000000 + phoneSeq)}`,
    password: "hashed-password",
    roles,
    ...(roles.includes("SALON_OWNER") ? { cnic: "42101-1234567-8" } : {}),
  });
};

let slot = 0;
const makeBooking = async ({ customer, barber, branch, service, status }) => {
  slot += 1;
  return Booking.create({
    customerId: customer._id,
    barberId: barber._id,
    branchId: branch._id,
    statusId: status._id,
    bookingDate: new Date("2026-01-10T00:00:00.000Z"),
    startTime: `${String(8 + (slot % 12)).padStart(2, "0")}:${String((Math.floor(slot / 12) % 12) * 5).padStart(2, "0")}`,
    endTime: "23:59",
    services: [
      {
        serviceId: service._id,
        name: service.name,
        price: service.price,
        durationMinutes: service.durationMinutes,
      },
    ],
    totalAmount: service.price,
    depositAmount: 0,
  });
};

const makeReview = (booking, rating, aiSentiment) =>
  Review.create({
    bookingId: booking._id,
    customerId: booking.customerId,
    barberId: booking.barberId,
    branchId: booking.branchId,
    rating,
    comment: "test",
    aiSentiment,
  });

let w; // world

beforeEach(async () => {
  slot = 0;
  const owner = await makeUser("Owner One", ["SALON_OWNER"]);
  const coldCustomer = await makeUser("Cold Customer");
  const regular = await makeUser("Regular Customer");
  const fan1 = await makeUser("Fan One");
  const fan2 = await makeUser("Fan Two");
  const barberUserA = await makeUser("Ali Barber", ["BARBER"]);
  const barberUserB = await makeUser("Bilal Barber", ["BARBER"]);
  const barberUserC = await makeUser("Chand Barber", ["BARBER"]);
  const barberUserD = await makeUser("Dawood Barber", ["BARBER"]);

  const mkBranch = (name, area, extra = {}) =>
    Branch.create({
      ownerId: owner._id,
      approvalStatus: "APPROVED",
      city: "Karachi",
      name,
      address: `${name} street`,
      area,
      // Without coordinates the 2dsphere index rejects the branch at random.
      location: { type: "Point", coordinates: [67.03, 24.81] },
      ...extra,
    });

  const salonA = await mkBranch("Top Cuts", "Clifton");
  const salonB = await mkBranch("Regular Cuts", "DHA");
  const salonNew = await mkBranch("Fresh Cuts", "Gulshan");
  const salonRejected = await mkBranch("Rejected Cuts", "Saddar", {
    approvalStatus: "REJECTED",
  });
  const salonClosed = await mkBranch("Closed Cuts", "Korangi", { isOpen: false });

  const mkProfile = (user, branch, specialties = []) =>
    BarberProfile.create({
      userId: user._id,
      currentBranchId: branch._id,
      specialties,
      isAvailable: true,
    });
  const profileA = await mkProfile(barberUserA, salonA, ["Beard"]);
  const profileB = await mkProfile(barberUserB, salonB, ["Haircut"]);
  const profileC = await mkProfile(barberUserC, salonNew);
  await mkProfile(barberUserD, salonRejected);

  const mkCategory = (branch, name) => Category.create({ branchId: branch._id, name });
  const catHair = await mkCategory(salonA, "Hair");
  const catFace = await mkCategory(salonB, "Face");

  const mkService = (branch, category, name, price, discountPercentage = 0) =>
    Service.create({
      branchId: branch._id,
      categoryId: category._id,
      name,
      price,
      discountPercentage,
      durationMinutes: 30,
    });
  const haircutA = await mkService(salonA, catHair, "Haircut", 1000);
  const beardA = await mkService(salonA, catHair, "Beard Trim", 500);
  const haircutB = await mkService(salonB, catHair, "Haircut", 800);
  // 20% off today (a dated discount; the old permanent field no longer counts).
  await ServiceDiscount.create({
    branchId: salonB._id,
    serviceIds: [haircutB._id],
    date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date()),
    percent: 20,
    source: "MANUAL",
  });
  const facialB = await mkService(salonB, catFace, "Facial", 1500);
  const haircutNew = await mkService(salonNew, catHair, "Haircut", 700);
  await mkService(salonRejected, catHair, "Rejected Haircut", 700);

  const completed = await Status.create({ name: "COMPLETED", type: "BOOKING" });
  const cancelled = await Status.create({ name: "CANCELLED", type: "BOOKING" });

  // Platform history: Top Cuts has many excellent reviews, Regular Cuts a few average ones.
  for (const fan of [fan1, fan2]) {
    for (let i = 0; i < 3; i++) {
      const booking = await makeBooking({
        customer: fan,
        barber: barberUserA,
        branch: salonA,
        service: haircutA,
        status: completed,
      });
      await makeReview(booking, 5, "POSITIVE");
    }
    const booking = await makeBooking({
      customer: fan,
      barber: barberUserB,
      branch: salonB,
      service: haircutB,
      status: completed,
    });
    await makeReview(booking, 3, "NEUTRAL");
  }

  // The regular customer keeps going to Regular Cuts / Bilal for a Haircut and loves it.
  for (let i = 0; i < 3; i++) {
    const booking = await makeBooking({
      customer: regular,
      barber: barberUserB,
      branch: salonB,
      service: haircutB,
      status: completed,
    });
    if (i === 0) await makeReview(booking, 5, "POSITIVE");
  }
  // A cancelled booking must not count as a preference signal.
  await makeBooking({
    customer: regular,
    barber: barberUserC,
    branch: salonNew,
    service: haircutNew,
    status: cancelled,
  });

  w = {
    coldCustomer,
    regular,
    barberUserA,
    barberUserB,
    barberUserC,
    barberUserD,
    profileA,
    profileB,
    profileC,
    salonA,
    salonB,
    salonNew,
    salonRejected,
    salonClosed,
    haircutA,
    haircutB,
    haircutNew,
    facialB,
    beardA,
    owner,
  };
});

// ─────────────────────────────────────────────
// PURE SCORING HELPERS
// ─────────────────────────────────────────────

describe("scoring helpers", () => {
  it("bayesianRating pulls tiny samples toward the prior", () => {
    const oneFive = bayesianRating(5, 1, 3.5);
    const manyFour = bayesianRating(4.6, 100, 3.5);
    expect(oneFive).toBeLessThan(manyFour);
    expect(bayesianRating(0, 0, 3.5)).toBeCloseTo(3.5);
  });

  it("sentimentValue is 0.5 without data and moves with positive/negative reviews", () => {
    expect(sentimentValue({})).toBe(0.5);
    expect(sentimentValue({ positive: 4, analyzed: 4 })).toBe(1);
    expect(sentimentValue({ negative: 4, analyzed: 4 })).toBe(0);
  });

  it("popularityValue and affinityValue stay within 0..1", () => {
    expect(popularityValue(0, 0)).toBe(0);
    expect(popularityValue(10, 10)).toBe(1);
    expect(affinityValue(0, 5)).toBe(0);
    expect(affinityValue(5, 5)).toBeLessThanOrEqual(1);
  });
});

// ─────────────────────────────────────────────
// AUTH
// ─────────────────────────────────────────────

describe("authentication and authorization", () => {
  const paths = [
    "/me/recommended-salons",
    "/me/recommended-barbers",
    "/me/recommended-services",
    "/me/recommendations",
  ];

  it.each(paths)("%s rejects requests without a token (401)", async (path) => {
    const res = await get(path);
    expect(res.status).toBe(401);
  });

  it.each(paths)("%s rejects non-customer roles (403)", async (path) => {
    const res = await get(path, w.barberUserA);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("ACCESS_DENIED");
  });

  it("validates query parameters (400)", async () => {
    expect((await get("/me/recommended-salons?limit=0", w.regular)).status).toBe(400);
    expect((await get("/me/recommended-salons?limit=999", w.regular)).status).toBe(400);
    expect((await get("/me/recommended-barbers?branchId=abc", w.regular)).status).toBe(400);
  });

  it("returns 404 for an unknown salon filter", async () => {
    const res = await get(
      `/me/recommended-barbers?branchId=${w.salonA._id.toString().replace(/.$/, "0")}`,
      w.regular,
    );
    expect([200, 404]).toContain(res.status);
    const missing = await get("/me/recommended-barbers?branchId=000000000000000000000000", w.regular);
    expect(missing.status).toBe(404);
  });
});

// ─────────────────────────────────────────────
// COLD START CUSTOMER
// ─────────────────────────────────────────────

describe("cold-start customer (no booking history)", () => {
  it("recommends the highest rated salon first with an explanation", async () => {
    const res = await get("/me/recommended-salons", w.coldCustomer);
    expect(res.status).toBe(200);

    const { meta, recommendations } = res.body.data;
    expect(meta.isColdStart).toBe(true);
    expect(meta.basedOnBookings).toBe(0);
    expect(meta.strategy).toBe("COLD_START_TOP_RATED_AND_POPULAR");

    expect(recommendations[0].name).toBe("Top Cuts");
    expect(recommendations[0].matchType).toBe("TOP_RATED");
    expect(recommendations[0].whyRecommended).toMatch(/^Recommended because /);
    expect(recommendations[0].whyRecommended).toMatch(/rated 5\/5/);
    recommendations.forEach((r) => {
      expect(r.reasons.length).toBeGreaterThan(0);
      expect(r.yourBookings).toBe(0);
    });
  });

  it("excludes rejected and closed salons", async () => {
    const res = await get("/me/recommended-salons", w.coldCustomer);
    const names = res.body.data.recommendations.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(["Top Cuts", "Regular Cuts", "Fresh Cuts"]));
    expect(names).not.toContain("Rejected Cuts");
    expect(names).not.toContain("Closed Cuts");
  });

  it("explains unreviewed salons honestly and ranks them below reviewed ones", async () => {
    const res = await get("/me/recommended-salons", w.coldCustomer);
    const list = res.body.data.recommendations;
    const fresh = list.find((r) => r.name === "Fresh Cuts");
    expect(fresh.ratingCount).toBe(0);
    expect(fresh.whyRecommended).toMatch(/no reviews yet/);
    expect(list.indexOf(fresh)).toBeGreaterThan(
      list.findIndex((r) => r.name === "Top Cuts"),
    );
  });

  it("recommends top rated barbers and popular services", async () => {
    const barbers = (await get("/me/recommended-barbers", w.coldCustomer)).body.data;
    expect(barbers.meta.isColdStart).toBe(true);
    expect(barbers.recommendations[0].name).toBe("Ali Barber");
    expect(barbers.recommendations.map((b) => b.name)).not.toContain("Dawood Barber");
    expect(barbers.recommendations[0].whyRecommended).toMatch(/Ali Barber is rated 5\/5/);

    const services = (await get("/me/recommended-services", w.coldCustomer)).body.data;
    expect(services.recommendations[0].name).toBe("Haircut");
    expect(services.recommendations[0].salon.name).toBe("Top Cuts");
    expect(services.recommendations.map((s) => s.name)).not.toContain("Rejected Haircut");
  });
});

// ─────────────────────────────────────────────
// EXISTING CUSTOMER
// ─────────────────────────────────────────────

describe("existing customer (has booking history)", () => {
  it("prioritises the salon the customer keeps booking", async () => {
    const res = await get("/me/recommended-salons", w.regular);
    expect(res.status).toBe(200);

    const { meta, recommendations } = res.body.data;
    expect(meta.isColdStart).toBe(false);
    expect(meta.basedOnBookings).toBe(3); // cancelled booking is ignored
    expect(meta.strategy).toBe("PERSONALIZED_BOOKING_HISTORY");

    expect(recommendations[0].name).toBe("Regular Cuts");
    expect(recommendations[0].matchType).toBe("PERSONALIZED");
    expect(recommendations[0].yourBookings).toBe(3);
    expect(recommendations[0].whyRecommended).toMatch(/you have booked here 3 times/);
    expect(recommendations[0].whyRecommended).toMatch(/you rated it 5\/5 before/);
  });

  it("does not treat a cancelled booking as preference", async () => {
    const res = await get("/me/recommended-salons", w.regular);
    const fresh = res.body.data.recommendations.find((r) => r.name === "Fresh Cuts");
    expect(fresh.yourBookings).toBe(0);
  });

  it("prioritises the barber the customer already books", async () => {
    const res = await get("/me/recommended-barbers", w.regular);
    const top = res.body.data.recommendations[0];
    expect(top.name).toBe("Bilal Barber");
    expect(top.matchType).toBe("PERSONALIZED");
    expect(top.whyRecommended).toMatch(/you have booked Bilal Barber 3 times before/);
    expect(top.whyRecommended).toMatch(/you rated Bilal Barber 5\/5 before/);
  });

  it("prioritises services the customer books (same salon first, same service elsewhere next)", async () => {
    const res = await get("/me/recommended-services", w.regular);
    const list = res.body.data.recommendations;
    expect(list[0].name).toBe("Haircut");
    expect(list[0].salon.name).toBe("Regular Cuts");
    expect(list[0].yourBookings).toBe(3);
    expect(list[0].finalPrice).toBe(640); // 800 with 20% discount
    expect(list[0].whyRecommended).toMatch(/you have booked this service 3 times/);

    const sameNameElsewhere = list.find(
      (s) => s.name === "Haircut" && s.salon.name === "Top Cuts",
    );
    const unrelated = list.find((s) => s.name === "Beard Trim");
    expect(list.indexOf(sameNameElsewhere)).toBeLessThan(list.indexOf(unrelated));
  });

  it("returns every recommendation type from the combined endpoint", async () => {
    const res = await get("/me/recommendations?limit=2", w.regular);
    expect(res.status).toBe(200);
    const { meta, salons, barbers, services } = res.body.data;
    expect(meta.isColdStart).toBe(false);
    expect(salons).toHaveLength(2);
    expect(barbers).toHaveLength(2);
    expect(services).toHaveLength(2);
  });

  it("filters services by salon and barbers by salon", async () => {
    const services = await get(
      `/me/recommended-services?branchId=${w.salonA._id}`,
      w.regular,
    );
    services.body.data.recommendations.forEach((s) =>
      expect(String(s.salon.salonId)).toBe(String(w.salonA._id)),
    );

    const barbers = await get(
      `/me/recommended-barbers?branchId=${w.salonB._id}`,
      w.regular,
    );
    expect(barbers.body.data.recommendations).toHaveLength(1);
    expect(barbers.body.data.recommendations[0].name).toBe("Bilal Barber");
  });

  it("filters salons by area", async () => {
    const res = await get("/me/recommended-salons?area=clifton", w.regular);
    expect(res.body.data.recommendations.map((r) => r.name)).toEqual(["Top Cuts"]);
  });
});
