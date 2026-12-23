import Joi from "joi";
import { MAX_DISCOUNT_PERCENT } from "../../config/discountSuggestion.js";

const objectId = Joi.string().regex(/^[0-9a-fA-F]{24}$/);
const date = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/);
const startTime = Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/);
// "24:00" is the end of the day; the end of a window is not included.
const endTime = Joi.string().pattern(/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/);

export const timeWindowKeys = { startTime, endTime };

export const createServiceDiscountSchema = Joi.object({
  branchId: objectId.required(),
  // Left out or empty: every active service of the salon.
  serviceIds: Joi.array().items(objectId).unique(),
  date: date.required(),
  startTime,
  endTime,
  discountPercentage: Joi.number().min(1).max(MAX_DISCOUNT_PERCENT).required(),
});

export const listServiceDiscountsQuerySchema = Joi.object({
  branchId: objectId.required(),
  status: Joi.string().valid("UPCOMING", "ACTIVE", "EXPIRED", "CANCELLED"),
  source: Joi.string().valid("MANUAL", "SUGGESTION"),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

export const discountIdParamSchema = Joi.object({
  discountId: objectId.required(),
});

export const cancelServiceDiscountSchema = Joi.object({
  branchId: objectId.required(),
});
