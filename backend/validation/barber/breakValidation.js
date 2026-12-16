import Joi from "joi";

export const takeBreakSchema = Joi.object({
  durationMinutes: Joi.number().integer().min(15).max(60).required().messages({
    "number.min": "Break must be at least 15 minutes.",
    "number.max": "Break cannot be longer than 60 minutes.",
    "any.required": "Duration is required",
  }),
  // Optional: a later time of today. Omitted means "from now".
  startTime: Joi.string()
    .pattern(/^([01]\d|2[0-3]):[0-5]\d$/)
    .messages({ "string.pattern.base": "startTime must be in HH:MM format" }),
  reason: Joi.string().trim().min(3).max(100).required().messages({
    "string.min": "Reason must be at least 3 characters.",
    "any.required": "Reason is required",
  }),
});

export const breakIdParamSchema = Joi.object({
  breakId: Joi.string().hex().length(24).required(),
});
