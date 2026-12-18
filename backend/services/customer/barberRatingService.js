import mongoose from "mongoose";
import { getRatingSummary } from "../review/reviewService.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import { isBarberBranchPublic } from "./publicBranchGate.js";

// ==========================================
// Get Barber Rating
// ==========================================

export const getBarberRating = async (barberId) => {
  // Step 1: Validate Barber ID
  if (
    !barberId ||
    !mongoose.Types.ObjectId.isValid(barberId)
  ) {
    const error = new Error("Invalid barber ID");
    error.statusCode = 400;
    throw error;
  }

  // Step 2: Check Barber Existence
  const barber =
    await barberProfileRepository.findBarberById(barberId);

  if (!barber || (barber.currentBranchId && !(await isBarberBranchPublic(barber)))) {
    const error = new Error("Barber not found");
    error.statusCode = 404;
    throw error;
  }

  // Step 3: Reviews are stored against the barber's user ID
  const summary = await getRatingSummary(
    "barberId",
    barber.userId?._id ?? barber.userId,
  );

  // Step 4: Return Rating Data
  return {
    barberId,
    averageRating: summary.averageRating,
    totalRatings: summary.totalRatings,
    ratingBreakdown: {
      5: summary.fiveStar,
      4: summary.fourStar,
      3: summary.threeStar,
      2: summary.twoStar,
      1: summary.oneStar,
    },
  };
};
