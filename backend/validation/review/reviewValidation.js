import Joi from "joi";

const ratingRule = Joi.number().integer().min(1).max(5).messages({
  "number.integer": "Rating must be a whole number",
  "number.min": "Rating must be at least 1",
  "number.max": "Rating cannot be more than 5",
  "any.required": "Rating is required",
});

const commentRule = Joi.string().trim().max(500).allow("", null).messages({
  "string.max": "Comment cannot be more than 500 characters",
});

export const createReviewSchema = Joi.object({
  bookingId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.pattern.base": "Invalid Booking ID format",
      "any.required": "Booking ID is required",
    }),
  rating: ratingRule.required(),
  comment: commentRule,
});

export const updateReviewSchema = Joi.object({
  rating: ratingRule,
  comment: commentRule,
}).or("rating", "comment");

export const ownerReviewsQuerySchema = Joi.object({
  branchId: Joi.string().hex().length(24),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
});
