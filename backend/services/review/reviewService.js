import mongoose from "mongoose";

import * as bookingRepository from "../../repository/bookingRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as reviewRepository from "../../repository/reviewRepository.js";
import * as branchRepository from "../../repository/branchRepository.js";
import { isSentimentEnabled } from "../../config/sentiment.js";
import { triggerReviewAnalysis } from "../sentiment/sentimentService.js";

export const REVIEW_WINDOW_DAYS = 14;
export const EDIT_WINDOW_HOURS = 24;

const round2 = (n) => Math.round(n * 100) / 100;

const toPaging = (query = {}) => ({
  page: Math.max(1, Number.parseInt(query.page, 10) || 1),
  limit: Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 10)),
});

// Additive review fields for one completed booking (same rules as the past
// bookings list). Not a COMPLETED booking: nothing to review.
export const reviewFieldsFor = (booking, reviewDoc, now = new Date()) => {
  const completed = booking.statusId?.name === "COMPLETED";
  const completedAt = completed ? booking.actualEndTime || booking.updatedAt || null : null;
  const review = reviewDoc ? toCustomerReview(reviewDoc) : null;
  const windowMs = REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  return {
    completedAt,
    review,
    canReview: completed && !review && (!completedAt || now - new Date(completedAt) <= windowMs),
    canEditReview: Boolean(review?.canEdit),
  };
};

export const toCustomerReview = (review) => {
  const editableUntil = new Date(
    review.createdAt.getTime() + EDIT_WINDOW_HOURS * 60 * 60 * 1000,
  );
  return {
    _id: review._id,
    bookingId: review.bookingId,
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    editableUntil,
    canEdit: Date.now() < editableUntil.getTime(),
  };
};

// The one rating aggregate used by every review screen.
const summarise = (rows) => {
  const count = (star) => rows.find((r) => r._id === star)?.count || 0;
  const totalRatings = rows.reduce((sum, r) => sum + r.count, 0);
  const totalStars = rows.reduce((sum, r) => sum + r._id * r.count, 0);

  return {
    averageRating: totalRatings ? round2(totalStars / totalRatings) : 0,
    totalRatings,
    fiveStar: count(5),
    fourStar: count(4),
    threeStar: count(3),
    twoStar: count(2),
    oneStar: count(1),
  };
};

export const getRatingSummary = async (field, id) =>
  summarise(await reviewRepository.getStarCounts(field, id));

// Owner view: one salon when branchId is given, otherwise all owned salons.
export const getOwnerReviews = async (ownerId, query = {}) => {
  const { page, limit } = toPaging(query);
  const owned = await branchRepository.findBranchesByOwnerIds([ownerId]);
  let branchIds = owned.map((b) => b._id);

  if (query.branchId) {
    const branch = await branchRepository.findBranchById(query.branchId);
    if (!branch) throw new Error("BRANCH_NOT_FOUND");
    if (String(branch.ownerId) !== String(ownerId)) throw new Error("UNAUTHORIZED");
    branchIds = [branch._id];
  }

  const { reviews, total } = await reviewRepository.findReviewsByBranches(
    branchIds,
    { page, limit },
  );
  const stats = summarise(await reviewRepository.getStarCountsForBranches(branchIds));

  return { reviews, page, limit, total, totalPages: Math.ceil(total / limit), stats };
};

const refreshRatings = async (barberUserId, branchId) => {
  const profile =
    await barberProfileRepository.findProfileByUserId(barberUserId);
  if (profile) {
    const barber = await getRatingSummary("barberId", barberUserId);
    await barberProfileRepository.setBarberRating(
      profile._id,
      barber.averageRating,
      barber.totalRatings,
    );
  }
  const salon = await getRatingSummary("branchId", branchId);
  await branchRepository.setBranchRating(
    branchId,
    salon.averageRating,
    salon.totalRatings,
  );
};

export const submitReview = async (customerId, payload) => {
  const { bookingId, rating, comment } = payload;

  const booking = await bookingRepository.findCompletedBookingById(
    bookingId,
    customerId,
  );
  if (!booking) throw new Error("INVALID_BOOKING");

  if (await reviewRepository.findReviewByBookingId(bookingId)) {
    throw new Error("ALREADY_REVIEWED");
  }

  // Visits completed before actualEndTime was recorded use updatedAt.
  const completedAt = booking.actualEndTime || booking.updatedAt;
  const windowMs = REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  if (completedAt && Date.now() - completedAt.getTime() > windowMs) {
    throw new Error("REVIEW_WINDOW_CLOSED");
  }

  let review;
  try {
    review = await reviewRepository.createReviewRecord({
      bookingId,
      customerId,
      barberId: booking.barberId,
      branchId: booking.branchId,
      rating,
      comment: (comment || "").trim(),
    });
  } catch (error) {
    if (error.code === 11000) throw new Error("ALREADY_REVIEWED");
    throw error;
  }

  await refreshRatings(booking.barberId, booking.branchId);
  // M7 (P4-42): the review is saved; its sentiment is worked out in the background.
  triggerReviewAnalysis(review._id);
  return toCustomerReview(review);
};

export const updateReview = async (customerId, reviewId, payload) => {
  if (!mongoose.Types.ObjectId.isValid(reviewId)) {
    throw new Error("REVIEW_NOT_FOUND");
  }
  const review = await reviewRepository.findReviewById(reviewId);
  // Another customer's review is reported as missing.
  if (!review || String(review.customerId) !== String(customerId)) {
    throw new Error("REVIEW_NOT_FOUND");
  }
  if (!toCustomerReview(review).canEdit) {
    throw new Error("EDIT_WINDOW_CLOSED");
  }

  const ratingChanged = payload.rating !== undefined && payload.rating !== review.rating;
  if (payload.rating !== undefined) review.rating = payload.rating;
  const commentChanged = payload.comment !== undefined;
  if (commentChanged) {
    review.comment = (payload.comment || "").trim();
    review.aiSentiment = "PENDING"; // needs analysing again
    review.aiConfidence = null;
  }
  // The stars are part of the sentiment, so new stars need a new analysis.
  if (!commentChanged && ratingChanged && isSentimentEnabled()) {
    review.aiSentiment = "PENDING";
    review.aiConfidence = null;
  }
  if (commentChanged || (ratingChanged && isSentimentEnabled())) {
    // An older analysis still running is dropped and the retries start again.
    review.aiSource = null;
    review.aiAnalysedAt = null;
    review.commentRevision = (review.commentRevision ?? 0) + 1;
    review.sentimentAttempts = 0;
    review.sentimentNextAttemptAt = null;
    review.sentimentLeaseUntil = null;
    review.sentimentLastError = null;
  }
  await reviewRepository.saveReview(review);
  await refreshRatings(review.barberId, review.branchId);
  if (review.aiSentiment === "PENDING") triggerReviewAnalysis(review._id);
  return toCustomerReview(review);
};

export const getCustomerReviewList = async (customerId, query = {}) => {
  const { page, limit } = toPaging(query);
  const { reviews, total } = await reviewRepository.findReviewsByCustomer(
    customerId,
    { page, limit },
  );
  return {
    reviews: reviews.map(toCustomerReview),
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
};

// Existing barber dashboard functionality
export const getBarberReviewsList = async (barberUserId, query = {}) => {
  const result = await reviewRepository.findReviewsForBarber(
    barberUserId,
    toPaging(query),
  );
  const stats = await getRatingSummary("barberId", barberUserId);
  return { ...result, stats };
};

// Customer views reviews of a particular barber
export const getReviewsForCustomer = async (barberProfileId, query = {}) => {
  if (!mongoose.Types.ObjectId.isValid(barberProfileId)) {
    throw new Error("INVALID_BARBER_PROFILE_ID");
  }

  // Resolve BarberProfile ID to its User ID
  const barberProfile =
    await barberProfileRepository.findBarberProfile(barberProfileId);

  if (!barberProfile || !barberProfile.userId) {
    throw new Error("BARBER_NOT_FOUND");
  }

  // Reuse existing review listing and rating statistics
  return await getBarberReviewsList(barberProfile.userId, query);
};
