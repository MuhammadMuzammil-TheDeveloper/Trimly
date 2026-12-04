import mongoose from "mongoose";

import * as bookingRepository from "../../repository/bookingRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as reviewRepository from "../../repository/reviewRepository.js";
import * as branchRepository from "../../repository/branchRepository.js";

export const submitReview = async (customerId, payload) => {
  const { bookingId, rating, comment } = payload;

  const booking = await bookingRepository.findCompletedBookingById(
    bookingId,
    customerId,
  );

  if (!booking) {
    throw new Error("INVALID_BOOKING");
  }

  const existingReview =
    await reviewRepository.findReviewByBookingId(bookingId);

  if (existingReview) {
    throw new Error("ALREADY_REVIEWED");
  }

  const newReview = await reviewRepository.createReviewRecord({
    bookingId,
    customerId,
    barberId: booking.barberId,
    branchId: booking.branchId,
    rating,
    comment,
  });

  const barberProfile = await barberProfileRepository.findProfileByUserId(
    booking.barberId,
  );

  if (barberProfile) {
    await barberProfileRepository.atomicUpdateBarberRating(
      barberProfile._id,
      rating,
    );
  }

  // Update salon branch rating
  await branchRepository.atomicUpdateBranchRating(booking.branchId, rating);

  return newReview;
};

// Existing barber dashboard functionality
export const getBarberReviewsList = async (barberUserId, query = {}) => {
  const page = Number(query.page ?? 1);
  const limit = Number(query.limit ?? 10);

  const result = await reviewRepository.findReviewsForBarber(barberUserId, {
    page,
    limit,
  });

  const stats = await reviewRepository.getBarberRatingStats(barberUserId);

  return {
    ...result,
    stats: stats[0] || {
      averageRating: 0,
      totalRatings: 0,
      fiveStar: 0,
      fourStar: 0,
      threeStar: 0,
      twoStar: 0,
      oneStar: 0,
    },
  };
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
