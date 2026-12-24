import Joi from "joi";
import { scheduleDaysRule } from "./scheduleDaysRule.js";

const timePattern = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

export const createScheduleRequestSchema = Joi.object({
  schedule: Joi.array()
    .items(
      Joi.object({
        dayOfWeek: Joi.string()
          .valid(
            "MONDAY",
            "TUESDAY",
            "WEDNESDAY",
            "THURSDAY",
            "FRIDAY",
            "SATURDAY",
            "SUNDAY",
          )
          .required(),
        startTime: Joi.string().pattern(timePattern).required(),
        endTime: Joi.string().pattern(timePattern).required(),
        breakStart: Joi.string().pattern(timePattern).allow(null, ""),
        breakEnd: Joi.string().pattern(timePattern).allow(null, ""),
        isWorkingDay: Joi.boolean().required(),
      }),
    )
    .min(1)
    .custom(scheduleDaysRule)
    .required(),
});

const dayName = Joi.string().valid(
  "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY",
);

export const reviewScheduleSchema = Joi.object({
  branchId: Joi.string().hex().length(24).required(),
  approvedDays: Joi.array().items(dayName).unique().optional(),
  rejectedDays: Joi.array().items(dayName).unique().optional(),
}).or("approvedDays", "rejectedDays"); // Kam az kam ek array zaroori hai

export const listScheduleRequestsQuerySchema = Joi.object({
  branchId: Joi.string().hex().length(24).required(),
});