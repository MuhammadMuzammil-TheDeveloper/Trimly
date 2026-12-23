import Joi from "joi";
import { DEFAULT_DAYS, MAX_DAYS, MAX_DISCOUNT_PERCENT } from "../../config/discountSuggestion.js";
import { timeWindowKeys } from "./serviceDiscountValidation.js";

const objectId = Joi.string().regex(/^[0-9a-fA-F]{24}$/);

export const listDiscountSuggestionsQuerySchema = Joi.object({
  branchId: objectId.required(),
  days: Joi.number().integer().min(1).max(MAX_DAYS).default(DEFAULT_DAYS),
});

export const suggestionIdParamSchema = Joi.object({
  suggestionId: objectId.required(),
});

export const acceptDiscountSuggestionSchema = Joi.object({
  branchId: objectId.required(),
  // Defaults: every active service, at the suggested percentage.
  serviceIds: Joi.array().items(objectId).min(1).unique(),
  discountPercentage: Joi.number().min(1).max(MAX_DISCOUNT_PERCENT),
  // Optional time window of the suggested day (Karachi). Default: the whole day.
  startTime: timeWindowKeys.startTime,
  endTime: timeWindowKeys.endTime,
});

export const ignoreDiscountSuggestionSchema = Joi.object({
  branchId: objectId.required(),
});
