import mongoose from "mongoose";
import {
  submitReview,
  getCustomerReviewList,
  getReviewsForCustomer,
} from "../review/reviewService.js";
import { createReviewSchema } from "../../validation/review/reviewValidation.js";

import { getSalonReviews } from "./salonService.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import { isBarberBranchPublic } from "./publicBranchGate.js";

// Customer-route aliases of the canonical review service (no second store).

const httpError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

export const getBarberReviews = async (barberProfileId, query = {}) => {
  try {
    if (!mongoose.isValidObjectId(barberProfileId)) {
      throw new Error("INVALID_BARBER_PROFILE_ID");
    }
    const barber = await barberProfileRepository.findBarberProfile(barberProfileId);
    if (barber?.currentBranchId && !(await isBarberBranchPublic(barber))) {
      throw new Error("BARBER_NOT_FOUND");
    }
    return await getReviewsForCustomer(barberProfileId, query);
  } catch (error) {
    if (error.message === "INVALID_BARBER_PROFILE_ID") {
      throw httpError("Invalid barber ID", 400);
    }
    if (error.message === "BARBER_NOT_FOUND") {
      throw httpError("Barber not found", 404);
    }
    throw error;
  }
};

export const createReview = async (userId, body) => {
  const { error, value } = createReviewSchema.validate(body);
  if (error) throw httpError(error.message, 400);
  try {
    return await submitReview(userId, value);
  } catch (e) {
    const status = {
      INVALID_BOOKING: 400,
      ALREADY_REVIEWED: 409,
      REVIEW_WINDOW_CLOSED: 422,
    }[e.message];
    if (status) throw httpError(e.message, status);
    throw e;
  }
};

export const getMyReviews = async (userId, query = {}) =>
  getCustomerReviewList(userId, query);

export const getBranchReviews = async (branchId, query = {}) =>
  getSalonReviews(branchId, query.page ?? 1, query.limit ?? 10);
