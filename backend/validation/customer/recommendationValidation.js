import Joi from "joi";
import { RECOMMENDATION_LIMITS } from "../../config/recommendation.js";

const objectId = (label) =>
  Joi.string()
    .hex()
    .length(24)
    .messages({
      "string.hex": `${label} must be a valid ID`,
      "string.length": `${label} must be a valid ID`,
    });

const limit = Joi.number()
  .integer()
  .min(1)
  .max(RECOMMENDATION_LIMITS.MAX)
  .default(RECOMMENDATION_LIMITS.DEFAULT)
  .messages({
    "number.base": "Limit must be a number",
    "number.integer": "Limit must be a whole number",
    "number.min": "Limit must be at least 1",
    "number.max": `Limit cannot be more than ${RECOMMENDATION_LIMITS.MAX}`,
  });

export const recommendedSalonsQuerySchema = Joi.object({
  limit,
  area: Joi.string().trim().max(100),
  city: Joi.string().trim().max(100),
});

export const recommendedBarbersQuerySchema = Joi.object({
  limit,
  branchId: objectId("Branch ID"),
});

export const recommendedServicesQuerySchema = Joi.object({
  limit,
  branchId: objectId("Branch ID"),
  categoryId: objectId("Category ID"),
});

export const allRecommendationsQuerySchema = Joi.object({
  limit,
  area: Joi.string().trim().max(100),
  city: Joi.string().trim().max(100),
});
