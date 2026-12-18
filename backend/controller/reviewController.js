
import * as reviewService from "../services/review/reviewService.js";

const getAuthUserId = (req) =>
  req.user?.id ?? req.user?._id ?? req.userId;

const REVIEW_ERRORS = {
  INVALID_BOOKING: [400, "Booking not found, not completed, or doesn't belong to you"],
  ALREADY_REVIEWED: [409, "You have already reviewed this booking"],
  REVIEW_WINDOW_CLOSED: [422, "Reviews can be written within 14 days of the visit"],
  EDIT_WINDOW_CLOSED: [422, "Reviews can be edited within 24 hours of submitting"],
  REVIEW_NOT_FOUND: [404, "Review not found"],
  BRANCH_NOT_FOUND: [404, "Salon not found"],
  UNAUTHORIZED: [403, "This salon is not yours"],
};

// `message` stays at the top level for existing app screens.
const sendReviewError = (res, error) => {
  const known = REVIEW_ERRORS[error.message];
  if (!known) console.error("Review Error:", error);
  const [status, message] = known || [500, "Internal server error"];
  const code = known ? error.message : "SERVER_ERROR";
  return res
    .status(status)
    .json({ success: false, message, error: { code, message } });
};

export const SubmitReview = async (req, res) => {
  try {
    const customerId = getAuthUserId(req);

    if (!customerId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const review = await reviewService.submitReview(
      customerId,
      req.body,
    );

    return res.status(201).json({
      success: true,
      message: "Review submitted successfully",
      data: review,
    });
  } catch (error) {
    console.error("SubmitReview Error:", error);

    return sendReviewError(res, error);
  }
};

// Customer edits their own review
export const UpdateReview = async (req, res) => {
  try {
    const review = await reviewService.updateReview(
      getAuthUserId(req),
      req.params.reviewId,
      req.body,
    );
    return res.status(200).json({
      success: true,
      message: "Review updated successfully",
      data: review,
    });
  } catch (error) {
    return sendReviewError(res, error);
  }
};

// Barber views their own reviews
export const GetMyReviews = async (req, res) => {
  try {
    const barberUserId = getAuthUserId(req);

    if (!barberUserId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const result = await reviewService.getBarberReviewsList(
      barberUserId,
      req.query,
    );

    return res.status(200).json({
      success: true,
      message: "Your reviews fetched successfully",
      data: result,
    });
  } catch (error) {
    console.error("GetMyReviews Error:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

// Customer views reviews of a particular barber
export const GetBarberReviewsForCustomer = async (req, res) => {
  try {
    const { barberProfileId } = req.params;

    const result =
      await reviewService.getReviewsForCustomer(
        barberProfileId,
        req.query,
      );

    return res.status(200).json({
      success: true,
      message: "Barber reviews fetched successfully",
      data: result,
    });
  } catch (error) {
    console.error("GetBarberReviewsForCustomer Error:", error);

    if (error.message === "INVALID_BARBER_PROFILE_ID") {
      return res.status(400).json({
        success: false,
        message: "Invalid barber profile ID",
      });
    }

    if (error.message === "BARBER_NOT_FOUND") {
      return res.status(404).json({
        success: false,
        message: "Barber profile not found",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const GetOwnerReviews = async (req, res) => {
  try {
    const data = await reviewService.getOwnerReviews(
      getAuthUserId(req),
      res.locals.validatedQuery,
    );
    return res.status(200).json({
      success: true,
      message: "Reviews fetched successfully",
      data,
    });
  } catch (error) {
    return sendReviewError(res, error);
  }
};
