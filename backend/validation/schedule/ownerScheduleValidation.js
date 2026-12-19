import Joi from "joi";
import { scheduleDaysRule } from "./scheduleDaysRule.js";
const timePattern = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

export const ownerSetScheduleSchema = Joi.object({
  branchId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.pattern.base": "Invalid Branch ID format",
      "any.required": "Branch ID is required",
    }),
  schedule: Joi.array().items(
    Joi.object({
      dayOfWeek: Joi.string().valid("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY").required(),
      startTime: Joi.string().pattern(timePattern).required(),
      endTime: Joi.string().pattern(timePattern).required(),
      breakStart: Joi.string().pattern(timePattern).allow(null, ""),
      breakEnd: Joi.string().pattern(timePattern).allow(null, ""),
      isWorkingDay: Joi.boolean().required()
    })
  ).min(1).custom(scheduleDaysRule).required()
});