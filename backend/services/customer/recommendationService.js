import { withEffectiveDiscounts } from "../booking/servicePricingService.js";
import mongoose from "mongoose";
import * as recommendationRepository from "../../repository/recommendationRepository.js";
import {
  RECOMMENDATION_BOOKING_STATUSES,
  RECOMMENDATION_LIMITS,
  RECOMMENDATION_STRATEGY,
  MATCH_TYPE,
  RATING_PRIOR_WEIGHT,
  DEFAULT_PRIOR_RATING,
  SALON_WEIGHTS,
  BARBER_WEIGHTS,
  SERVICE_WEIGHTS,
  COLD_START_SALON_WEIGHTS,
  COLD_START_BARBER_WEIGHTS,
  COLD_START_SERVICE_WEIGHTS,
  MAX_SERVICE_DISCOUNT_PERCENT,
  REASON_THRESHOLDS,
} from "../../config/recommendation.js";
import { groupByAvailability } from "./barberGroupingService.js";

// ==================== HAIRSTYLE RECOMMENDATIONS (not part of this feature) ====================

export const createHairstyleRecommendation = async (userId, payload) => {
  // TODO: Validate input and save the hairstyle recommendation request.
  throw new Error("NOT_IMPLEMENTED");
};

export const getMyHairstyleRequests = async (userId, filters = {}) => {
  // TODO: Get this customer's hairstyle recommendation history.
  throw new Error("NOT_IMPLEMENTED");
};

// ==================== HELPERS ====================

const createError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const idOf = (value) => String(value?._id ?? value);
const clamp01 = (n) => Math.min(1, Math.max(0, n));
const round1 = (n) => Math.round(n * 10) / 10;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const increment = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);

const joinReasons = (reasons) => {
  if (reasons.length <= 1) return reasons[0] || "";
  return `${reasons.slice(0, -1).join(", ")} and ${reasons[reasons.length - 1]}`;
};

const resolveLimit = (value) => {
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1) return RECOMMENDATION_LIMITS.DEFAULT;
  return Math.min(limit, RECOMMENDATION_LIMITS.MAX);
};

// ---------- Pure scoring helpers (exported for unit tests) ----------

// Smoothed 1..5 rating so tiny review counts cannot dominate the ranking.
export const bayesianRating = (avg, count, prior) =>
  (RATING_PRIOR_WEIGHT * prior + (avg || 0) * count) /
  (RATING_PRIOR_WEIGHT + count);

// 0..1. Positive reviews push it above 0.5, negative reviews below.
export const sentimentValue = ({ positive = 0, negative = 0, analyzed = 0 }) =>
  analyzed > 0 ? clamp01(0.5 + (0.5 * (positive - negative)) / analyzed) : 0.5;

// Log-scaled share of the most popular item (so a huge outlier does not flatten the rest).
export const popularityValue = (count, maxCount) =>
  maxCount > 0 ? Math.log1p(count || 0) / Math.log1p(maxCount) : 0;

// Mix of "share of my bookings" and "how often I repeat it".
export const affinityValue = (count, total) =>
  total > 0 && count > 0
    ? clamp01((0.6 * count) / total + 0.4 * Math.min(count / 3, 1))
    : 0;

// ---------- Context (customer profile + platform statistics) ----------

const ratingInfo = (stats, fallback, prior) => {
  let avg = 0;
  let count = 0;

  if (stats?.count > 0) {
    avg = stats.avgRating;
    count = stats.count;
  } else if (fallback?.ratingCount > 0 && fallback?.avgRating > 0) {
    avg = fallback.avgRating;
    count = fallback.ratingCount;
  }

  const positive = stats?.positive || 0;
  const negative = stats?.negative || 0;
  const analyzed = positive + negative + (stats?.neutral || 0);

  return {
    avg: count ? round1(avg) : null,
    count,
    quality: clamp01(bayesianRating(avg, count, prior) / 5),
    sentiment: sentimentValue({ positive, negative, analyzed }),
    positiveShare: analyzed > 0 ? positive / analyzed : 0,
    analyzed,
  };
};

const toStatsMap = (rows) => new Map(rows.map((row) => [idOf(row._id), row]));
const toCountMap = (rows) => new Map(rows.map((row) => [idOf(row._id), row.count]));
const maxOf = (map) => Math.max(0, ...map.values());

const averageRatingsByKey = (reviews, key) => {
  const sums = new Map();
  for (const review of reviews) {
    const id = idOf(review[key]);
    const entry = sums.get(id) || { total: 0, count: 0 };
    entry.total += review.rating;
    entry.count += 1;
    sums.set(id, entry);
  }
  return new Map([...sums].map(([id, e]) => [id, e.total / e.count]));
};

const buildContext = async (customerId) => {
  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    throw createError("Invalid user ID", 400);
  }

  const statusIds = await recommendationRepository.findBookingStatusIds(
    RECOMMENDATION_BOOKING_STATUSES,
  );

  const [
    bookings,
    myReviews,
    branchReviewRows,
    barberReviewRows,
    branchBookingRows,
    barberBookingRows,
    serviceBookingRows,
  ] = await Promise.all([
    recommendationRepository.findCustomerBookings(customerId, statusIds),
    recommendationRepository.findCustomerReviews(customerId),
    recommendationRepository.aggregateReviewStats("branchId"),
    recommendationRepository.aggregateReviewStats("barberId"),
    recommendationRepository.aggregateBookingCounts("branchId", statusIds),
    recommendationRepository.aggregateBookingCounts("barberId", statusIds),
    recommendationRepository.aggregateServiceBookingCounts(statusIds),
  ]);

  // Customer profile derived from their own booking history.
  const profile = {
    totalBookings: bookings.length,
    branchCounts: new Map(),
    barberCounts: new Map(),
    serviceIdCounts: new Map(),
    serviceNameCounts: new Map(),
    categoryCounts: new Map(),
    categoryNames: new Map(),
    areaCounts: new Map(),
    totalServicePicks: 0,
  };

  for (const booking of bookings) {
    increment(profile.branchCounts, idOf(booking.branchId));
    increment(profile.barberCounts, idOf(booking.barberId));

    for (const service of booking.services || []) {
      if (service.serviceId) {
        increment(profile.serviceIdCounts, idOf(service.serviceId));
        profile.totalServicePicks += 1;
      }
      if (service.name) {
        increment(profile.serviceNameCounts, service.name.trim().toLowerCase());
      }
    }
  }

  // Categories of the services the customer has booked.
  const bookedServices = await recommendationRepository.findServicesByIds(
    [...profile.serviceIdCounts.keys()],
  );
  for (const service of bookedServices) {
    if (!service.categoryId) continue;
    const categoryId = idOf(service.categoryId);
    increment(
      profile.categoryCounts,
      categoryId,
      profile.serviceIdCounts.get(idOf(service._id)) || 0,
    );
    if (service.categoryId.name) {
      profile.categoryNames.set(categoryId, service.categoryId.name);
    }
  }

  // Platform-wide statistics, all from live MongoDB data.
  const branchStats = toStatsMap(branchReviewRows);
  const reviewTotal = branchReviewRows.reduce((sum, r) => sum + r.count, 0);
  const prior =
    reviewTotal > 0
      ? branchReviewRows.reduce((sum, r) => sum + r.avgRating * r.count, 0) /
        reviewTotal
      : DEFAULT_PRIOR_RATING;

  const branchPopularity = toCountMap(branchBookingRows);
  const barberPopularity = toCountMap(barberBookingRows);
  const servicePopularity = toCountMap(serviceBookingRows);

  return {
    isColdStart: profile.totalBookings === 0,
    profile,
    prior,
    myBranchRatings: averageRatingsByKey(myReviews, "branchId"),
    myBarberRatings: averageRatingsByKey(myReviews, "barberId"),
    branchStats,
    barberStats: toStatsMap(barberReviewRows),
    branchPopularity,
    barberPopularity,
    servicePopularity,
    maxBranchPopularity: maxOf(branchPopularity),
    maxBarberPopularity: maxOf(barberPopularity),
    maxServicePopularity: maxOf(servicePopularity),
  };
};

const buildMeta = (ctx) => ({
  isColdStart: ctx.isColdStart,
  strategy: ctx.isColdStart
    ? RECOMMENDATION_STRATEGY.COLD_START
    : RECOMMENDATION_STRATEGY.PERSONALIZED,
  basedOnBookings: ctx.profile.totalBookings,
});

// ---------- Scoring + explanation ----------

// factor: { key, weight, value (0..1, ownRating may be -1..1), reason (string|null) }
const PERSONAL_KEYS = new Set([
  "affinity",
  "category",
  "branchAffinity",
  "area",
  "specialty",
  "ownRating",
]);

const finalize = (factors, ctx, fallbackReason) => {
  const rawScore = factors.reduce((sum, f) => sum + f.weight * f.value, 0);

  const reasons = factors
    .filter((f) => f.reason && f.weight * f.value > 0)
    .sort((a, b) => b.weight * b.value - a.weight * a.value)
    .slice(0, REASON_THRESHOLDS.maxReasons)
    .map((f) => f.reason);

  if (!reasons.length) reasons.push(fallbackReason);

  const personalized =
    !ctx.isColdStart &&
    factors.some((f) => PERSONAL_KEYS.has(f.key) && f.value > 0);

  return {
    score: clamp01(rawScore),
    matchScore: Math.round(clamp01(rawScore) * 1000) / 10,
    matchType: personalized ? MATCH_TYPE.PERSONALIZED : MATCH_TYPE.TOP_RATED,
    whyRecommended: `Recommended because ${joinReasons(reasons)}.`,
    reasons,
  };
};

const ratingReason = (subject, info) =>
  info.avg !== null && info.avg >= REASON_THRESHOLDS.minAvgRating
    ? `${subject} is rated ${info.avg}/5 by ${plural(info.count, "customer")}`
    : null;

const sentimentReason = (info) =>
  info.analyzed > 0 && info.positiveShare >= REASON_THRESHOLDS.minPositiveShare
    ? `${Math.round(info.positiveShare * 100)}% of the analysed reviews are positive`
    : null;

const fallbackFor = (info) =>
  info.avg !== null
    ? `it has an average rating of ${info.avg}/5 from ${plural(info.count, "review")}`
    : "it is newly listed and has no reviews yet";

const ownRatingFactor = (weight, rating, subject = "it") => ({
  key: "ownRating",
  weight,
  value: rating === undefined ? 0 : (rating - 3) / 2,
  reason:
    rating !== undefined && rating >= REASON_THRESHOLDS.minOwnRating
      ? `you rated ${subject} ${round1(rating)}/5 before`
      : null,
});

const byScoreThenReviews = (a, b) =>
  b.score - a.score ||
  (b.ratingCount || 0) - (a.ratingCount || 0) ||
  String(a.name).localeCompare(String(b.name));

const stripScore = ({ score, ...rest }) => rest;

// ==================== RANKERS ====================

const rankSalons = (branches, ctx, limit) => {
  const weights = ctx.isColdStart ? COLD_START_SALON_WEIGHTS : SALON_WEIGHTS;
  const { profile } = ctx;

  const ranked = branches.map((branch) => {
    const branchId = idOf(branch._id);
    const info = ratingInfo(ctx.branchStats.get(branchId), branch, ctx.prior);
    const bookings = ctx.branchPopularity.get(branchId) || 0;
    const popularity = popularityValue(bookings, ctx.maxBranchPopularity);
    const timesBooked = profile.branchCounts.get(branchId) || 0;
    const areaShare = profile.areaCounts.get(String(branch.area).toLowerCase()) || 0;

    const factors = [
      {
        key: "quality",
        weight: weights.quality,
        value: info.quality,
        reason: ratingReason("it", info),
      },
      {
        key: "sentiment",
        weight: weights.sentiment,
        value: info.sentiment,
        reason: sentimentReason(info),
      },
      {
        key: "popularity",
        weight: weights.popularity,
        value: popularity,
        reason:
          popularity >= REASON_THRESHOLDS.minPopularity
            ? `it is popular with ${plural(bookings, "booking")} on Trimly`
            : null,
      },
    ];

    if (!ctx.isColdStart) {
      factors.push(
        {
          key: "affinity",
          weight: weights.affinity,
          value: affinityValue(timesBooked, profile.totalBookings),
          reason: timesBooked
            ? `you have booked here ${plural(timesBooked, "time")}`
            : null,
        },
        ownRatingFactor(weights.ownRating, ctx.myBranchRatings.get(branchId)),
        {
          key: "area",
          weight: weights.area,
          value: areaShare,
          reason:
            areaShare >= REASON_THRESHOLDS.minPopularity
              ? `it is in ${branch.area}, where you usually book`
              : null,
        },
      );
    }

    return {
      salonId: branch._id,
      name: branch.name,
      address: branch.address,
      area: branch.area,
      city: branch.city,
      location: branch.location,
      avgRating: info.avg,
      ratingCount: info.count,
      completedBookings: bookings,
      yourBookings: timesBooked,
      ...finalize(factors, ctx, fallbackFor(info)),
    };
  });

  return ranked.sort(byScoreThenReviews).slice(0, limit).map(stripScore);
};

const rankBarbers = (profiles, branchMap, ctx, limit) => {
  const weights = ctx.isColdStart ? COLD_START_BARBER_WEIGHTS : BARBER_WEIGHTS;
  const { profile } = ctx;
  const bookedServiceNames = [...profile.serviceNameCounts.keys()];

  const ranked = profiles
    .filter(
      (p) =>
        p.userId &&
        !p.userId.deletedAt &&
        branchMap.has(idOf(p.currentBranchId)),
    )
    .map((barber) => {
      const userId = idOf(barber.userId);
      const branch = branchMap.get(idOf(barber.currentBranchId));
      const branchId = idOf(branch._id);
      const name = barber.userId.name;
      const info = ratingInfo(ctx.barberStats.get(userId), barber, ctx.prior);
      const bookings = ctx.barberPopularity.get(userId) || 0;
      const popularity = popularityValue(bookings, ctx.maxBarberPopularity);
      const timesBooked = profile.barberCounts.get(userId) || 0;
      const salonVisits = profile.branchCounts.get(branchId) || 0;

      const matchedSpecialty = (barber.specialties || []).find((specialty) => {
        const s = specialty.trim().toLowerCase();
        return (
          s.length >= 3 &&
          bookedServiceNames.some((n) => n.includes(s) || s.includes(n))
        );
      });

      const factors = [
        {
          key: "quality",
          weight: weights.quality,
          value: info.quality,
          reason: ratingReason(name, info),
        },
        {
          key: "sentiment",
          weight: weights.sentiment,
          value: info.sentiment,
          reason: sentimentReason(info),
        },
        {
          key: "popularity",
          weight: weights.popularity,
          value: popularity,
          reason:
            popularity >= REASON_THRESHOLDS.minPopularity
              ? `${name} has completed ${plural(bookings, "booking")} on Trimly`
              : null,
        },
      ];

      if (!ctx.isColdStart) {
        factors.push(
          {
            key: "affinity",
            weight: weights.affinity,
            value: affinityValue(timesBooked, profile.totalBookings),
            reason: timesBooked
              ? `you have booked ${name} ${plural(timesBooked, "time")} before`
              : null,
          },
          ownRatingFactor(weights.ownRating, ctx.myBarberRatings.get(userId), name),
          {
            key: "branchAffinity",
            weight: weights.branchAffinity,
            value: affinityValue(salonVisits, profile.totalBookings),
            reason: salonVisits
              ? `${name} works at ${branch.name}, where you have booked before`
              : null,
          },
          {
            key: "specialty",
            weight: weights.specialty,
            value: matchedSpecialty ? 1 : 0,
            reason: matchedSpecialty
              ? `${name} specialises in ${matchedSpecialty}, similar to services you book`
              : null,
          },
        );
      }

      return {
        barberId: barber._id,
        barberUserId: barber.userId._id,
        name,
        profilePhoto: barber.userId.profilePhoto,
        bio: barber.bio,
        specialties: barber.specialties,
        isAvailable: barber.isAvailable,
        salon: {
          salonId: branch._id,
          name: branch.name,
          area: branch.area,
          city: branch.city,
        },
        avgRating: info.avg,
        ratingCount: info.count,
        completedBookings: bookings,
        yourBookings: timesBooked,
        ...finalize(factors, ctx, fallbackFor(info)),
      };
    });

  return ranked.sort(byScoreThenReviews).slice(0, limit).map(stripScore);
};

const rankServices = (services, branchMap, ctx, limit) => {
  const weights = ctx.isColdStart ? COLD_START_SERVICE_WEIGHTS : SERVICE_WEIGHTS;
  const { profile } = ctx;

  const ranked = services
    .filter((s) => branchMap.has(idOf(s.branchId)))
    .map((service) => {
      const serviceId = idOf(service._id);
      const branch = branchMap.get(idOf(service.branchId));
      const branchId = idOf(branch._id);
      const info = ratingInfo(ctx.branchStats.get(branchId), branch, ctx.prior);
      const bookings = ctx.servicePopularity.get(serviceId) || 0;
      const popularity = popularityValue(bookings, ctx.maxServicePopularity);
      const discount = service.discountPercentage || 0;
      const nameKey = service.name.trim().toLowerCase();
      const exactCount = profile.serviceIdCounts.get(serviceId) || 0;
      const nameCount = profile.serviceNameCounts.get(nameKey) || 0;
      const categoryId = service.categoryId ? idOf(service.categoryId) : null;
      const categoryCount = categoryId ? profile.categoryCounts.get(categoryId) || 0 : 0;
      const salonVisits = profile.branchCounts.get(branchId) || 0;

      const factors = [
        {
          key: "quality",
          weight: weights.quality,
          value: info.quality,
          reason: ratingReason(branch.name, info),
        },
        {
          key: "sentiment",
          weight: weights.sentiment,
          value: info.sentiment,
          reason: sentimentReason(info),
        },
        {
          key: "popularity",
          weight: weights.popularity,
          value: popularity,
          reason:
            popularity >= REASON_THRESHOLDS.minPopularity
              ? `${plural(bookings, "customer")} have booked it`
              : null,
        },
        {
          key: "discount",
          weight: weights.discount,
          value: clamp01(discount / MAX_SERVICE_DISCOUNT_PERCENT),
          reason: discount > 0 ? `it currently has a ${discount}% discount` : null,
        },
      ];

      if (!ctx.isColdStart) {
        factors.push(
          {
            key: "affinity",
            weight: weights.affinity,
            value: Math.max(
              affinityValue(exactCount, profile.totalServicePicks),
              0.7 * affinityValue(nameCount, profile.totalServicePicks),
            ),
            reason: exactCount
              ? `you have booked this service ${plural(exactCount, "time")}`
              : nameCount
                ? `you often book ${service.name}`
                : null,
          },
          {
            key: "category",
            weight: weights.category,
            value: affinityValue(categoryCount, profile.totalServicePicks),
            reason: categoryCount
              ? `it is in the ${profile.categoryNames.get(categoryId) || "category"} category you book often`
              : null,
          },
          {
            key: "branchAffinity",
            weight: weights.branchAffinity,
            value: affinityValue(salonVisits, profile.totalBookings),
            reason: salonVisits
              ? `it is offered at ${branch.name}, where you have booked before`
              : null,
          },
        );
      }

      const finalPrice = Math.round(service.price * (1 - discount / 100));

      return {
        serviceId: service._id,
        name: service.name,
        description: service.description,
        price: service.price,
        discountPercentage: discount,
        finalPrice,
        durationMinutes: service.durationMinutes,
        category: service.categoryId
          ? { categoryId: service.categoryId._id, name: service.categoryId.name }
          : null,
        salon: {
          salonId: branch._id,
          name: branch.name,
          area: branch.area,
          city: branch.city,
          avgRating: info.avg,
        },
        ratingCount: info.count,
        completedBookings: bookings,
        yourBookings: exactCount,
        ...finalize(factors, ctx, fallbackFor(info)),
      };
    });

  return ranked.sort(byScoreThenReviews).slice(0, limit).map(stripScore);
};

// ==================== LOADERS ====================

// Share of the customer's bookings made in each area (0..1).
const computeAreaAffinity = (ctx, branches) => {
  const { profile } = ctx;
  profile.areaCounts = new Map();
  if (!profile.totalBookings) return;

  for (const branch of branches) {
    const visits = profile.branchCounts.get(idOf(branch._id)) || 0;
    if (visits) increment(profile.areaCounts, String(branch.area).toLowerCase(), visits);
  }
  for (const [area, visits] of profile.areaCounts) {
    profile.areaCounts.set(area, visits / profile.totalBookings);
  }
};

// All open, non-rejected salons; optionally narrowed to one salon (404 if unknown).
const loadBranches = async (ctx, branchId) => {
  const branches = await recommendationRepository.findCandidateBranches();
  computeAreaAffinity(ctx, branches);

  if (!branchId) return branches;

  const selected = branches.filter((b) => idOf(b._id) === branchId);
  if (!selected.length) throw createError("Salon not found", 404);
  return selected;
};

const filterByLocation = (branches, { area, city } = {}) => {
  const wantedArea = area?.trim().toLowerCase();
  const wantedCity = city?.trim().toLowerCase();

  return branches.filter(
    (b) =>
      (!wantedArea || String(b.area).toLowerCase().includes(wantedArea)) &&
      (!wantedCity || String(b.city).toLowerCase().includes(wantedCity)),
  );
};

const asMap = (branches) => new Map(branches.map((b) => [idOf(b._id), b]));

// Every barber is ranked first, then split by availability, so the limit cannot
// drop a good match just because of its group.
const recommendBarbers = async (profiles, branchMap, ctx, limit) => {
  const ranked = rankBarbers(profiles, branchMap, ctx, Infinity);
  const groups = await groupByAvailability(ranked, profiles, limit);

  return {
    list: [...groups.available, ...groups.onBreak, ...groups.onLeave],
    groups,
  };
};

// ==================== PUBLIC API ====================

export const getRecommendedSalons = async (userId, filters = {}) => {
  const ctx = await buildContext(userId);
  const branches = await loadBranches(ctx);

  return {
    meta: buildMeta(ctx),
    recommendations: rankSalons(
      filterByLocation(branches, filters),
      ctx,
      resolveLimit(filters.limit),
    ),
  };
};

export const getRecommendedBarbers = async (userId, filters = {}) => {
  const ctx = await buildContext(userId);
  const branches = await loadBranches(ctx, filters.branchId);
  const profiles = await recommendationRepository.findCandidateBarberProfiles(
    branches.map((b) => b._id),
  );

  const { list, groups } = await recommendBarbers(
    profiles,
    asMap(branches),
    ctx,
    resolveLimit(filters.limit),
  );

  return { meta: buildMeta(ctx), recommendations: list, groups };
};

export const getRecommendedServices = async (userId, filters = {}) => {
  const ctx = await buildContext(userId);
  const branches = await loadBranches(ctx, filters.branchId);
  // `discountPercentage` is the discount active right now.
  const services = await withEffectiveDiscounts(
    await recommendationRepository.findCandidateServices({
      branchIds: branches.map((b) => b._id),
      categoryId: filters.categoryId,
    }),
  );

  return {
    meta: buildMeta(ctx),
    recommendations: rankServices(
      services,
      asMap(branches),
      ctx,
      resolveLimit(filters.limit),
    ),
  };
};

export const getAllRecommendations = async (userId, filters = {}) => {
  const ctx = await buildContext(userId);
  const limit = resolveLimit(filters.limit);
  const branches = await loadBranches(ctx);
  const branchIds = branches.map((b) => b._id);

  const [profiles, candidateServices] = await Promise.all([
    recommendationRepository.findCandidateBarberProfiles(branchIds),
    recommendationRepository.findCandidateServices({ branchIds }),
  ]);
  const services = await withEffectiveDiscounts(candidateServices);

  const branchMap = asMap(branches);
  const barbers = await recommendBarbers(profiles, branchMap, ctx, limit);

  return {
    meta: buildMeta(ctx),
    salons: rankSalons(filterByLocation(branches, filters), ctx, limit),
    barbers: barbers.list,
    barberGroups: barbers.groups,
    services: rankServices(services, branchMap, ctx, limit),
  };
};
