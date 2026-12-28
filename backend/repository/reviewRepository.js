import Review from "../model/reviewModel.js";
import User from "../model/userModel.js";
import mongoose from "mongoose";

// Get reviews for a specific salon (Branch Profile)
export const findReviewsBySalonId = async (branchId, skip, limit) => {
  return await Review.find({ branchId, deletedAt: null })
    .populate("customerId", "name profilePhoto")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

// Count salon reviews
export const countReviewsBySalonId = async (branchId) => {
  return await Review.countDocuments({ branchId, deletedAt: null });
};

// Get Rating Stats for a Barber (Header UI ke liye)
export const getBarberRatingStats = async (barberId) => {
  return await Review.aggregate([
    {
      $match: {
        barberId: new mongoose.Types.ObjectId(barberId),
        deletedAt: null,
      },
    },
    {
      $group: {
        _id: "$barberId",
        averageRating: { $avg: "$rating" },
        totalRatings: { $sum: 1 },
        fiveStar: { $sum: { $cond: [{ $eq: ["$rating", 5] }, 1, 0] } },
        fourStar: { $sum: { $cond: [{ $eq: ["$rating", 4] }, 1, 0] } },
        threeStar: { $sum: { $cond: [{ $eq: ["$rating", 3] }, 1, 0] } },
        twoStar: { $sum: { $cond: [{ $eq: ["$rating", 2] }, 1, 0] } },
        oneStar: { $sum: { $cond: [{ $eq: ["$rating", 1] }, 1, 0] } },
      },
    },
  ]);
};

// Check for duplicate review
export const findReviewByBookingId = async (bookingId) => {
  return await Review.findOne({ bookingId, deletedAt: null });
};

// Create new review
export const createReviewRecord = async (reviewData) => {
  return await Review.create(reviewData);
};

// Get Paginated Reviews for Barber Dashboard (Replaces the redundant findReviewsByBarberId)
export const findReviewsForBarber = async (
  barberUserId,
  { page = 1, limit = 10 },
) => {
  const filter = { barberId: barberUserId, deletedAt: null };
  const [reviews, total] = await Promise.all([
    Review.find(filter)
      .populate("customerId", "name profilePhoto")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Review.countDocuments(filter),
  ]);
  return { reviews, total, page, limit, totalPages: Math.ceil(total / limit) };
};

export const findReviewById = async (reviewId) =>
  Review.findOne({ _id: reviewId, deletedAt: null });

export const saveReview = async (review) => review.save();

export const findReviewsByCustomer = async (customerId, { page, limit }) => {
  const filter = { customerId, deletedAt: null };
  const [reviews, total] = await Promise.all([
    Review.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Review.countDocuments(filter),
  ]);
  return { reviews, total };
};

// Count per star for one barber (barberId) or salon (branchId).
export const getStarCounts = async (field, id) =>
  Review.aggregate([
    { $match: { [field]: new mongoose.Types.ObjectId(String(id)), deletedAt: null } },
    { $group: { _id: "$rating", count: { $sum: 1 } } },
  ]);

export const findReviewsByBranches = async (branchIds, { page, limit }) => {
  const filter = { branchId: { $in: branchIds }, deletedAt: null };
  const [reviews, total] = await Promise.all([
    Review.find(filter)
      .select("branchId barberId rating comment createdAt")
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Review.countDocuments(filter),
  ]);
  return { reviews, total };
};

export const getStarCountsForBranches = async (branchIds) =>
  Review.aggregate([
    {
      $match: {
        branchId: { $in: branchIds.map((id) => new mongoose.Types.ObjectId(String(id))) },
        deletedAt: null,
      },
    },
    { $group: { _id: "$rating", count: { $sum: 1 } } },
  ]);

export const findReviewsByBookingIds = async (bookingIds) =>
  Review.find({ bookingId: { $in: bookingIds }, deletedAt: null }).lean();


// ======================================
// P4-42 SENTIMENT
// ======================================

const revisionFilter = (revision) =>
  revision === 0
    ? { $or: [{ commentRevision: 0 }, { commentRevision: null }] }
    : { commentRevision: revision };

// Takes one PENDING review that is due and holds it for a while, so two
// workers never analyse the same review. Gives up after maxAttempts.
export const claimReviewForSentiment = async (reviewId, now, leaseUntil, maxAttempts) =>
  Review.findOneAndUpdate(
    {
      ...(reviewId ? { _id: reviewId } : {}),
      aiSentiment: "PENDING",
      deletedAt: null,
      $and: [
        { $or: [{ sentimentLeaseUntil: null }, { sentimentLeaseUntil: { $lte: now } }] },
        { $or: [{ sentimentNextAttemptAt: null }, { sentimentNextAttemptAt: { $lte: now } }] },
        { $or: [{ sentimentAttempts: null }, { sentimentAttempts: { $lt: maxAttempts } }] },
      ],
    },
    { $set: { sentimentLeaseUntil: leaseUntil } },
    { sort: { createdAt: 1 }, returnDocument: "after" },
  ).lean();

// Only stores the result when the review was not edited meanwhile.
export const saveSentimentResult = async (reviewId, revision, fields) =>
  Review.findOneAndUpdate(
    { _id: reviewId, aiSentiment: "PENDING", deletedAt: null, ...revisionFilter(revision) },
    {
      $set: {
        ...fields,
        sentimentLeaseUntil: null,
        sentimentNextAttemptAt: null,
        sentimentLastError: null,
      },
    },
    { returnDocument: "after" },
  ).lean();

export const markSentimentAttemptFailed = async (reviewId, revision, fields) =>
  Review.updateOne(
    { _id: reviewId, aiSentiment: "PENDING", ...revisionFilter(revision) },
    { $set: { ...fields, sentimentLeaseUntil: null } },
  );

export const findBranchReviewsSince = async (branchId, since) =>
  Review.find({ branchId, deletedAt: null, createdAt: { $gte: since } })
    .select("aiSentiment createdAt")
    .lean();

export const findBranchIdsWithReviewsSince = async (since) =>
  Review.distinct("branchId", { deletedAt: null, createdAt: { $gte: since } });
