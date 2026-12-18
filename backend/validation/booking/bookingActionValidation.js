import Joi from "joi";

const timePattern = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

export const rejectBookingSchema = Joi.object({
  reason: Joi.string()
    .min(3)
    .required()
    .messages({ "any.required": "Rejection reason is required" }),
});

export const offPeakActionSchema = Joi.object({
  action: Joi.string().valid("ACCEPT", "REJECT").required(),
  reason: Joi.string().when("action", {
    is: "REJECT",
    then: Joi.string()
      .min(3)
      .required()
      .messages({ "any.required": "Reason is required for rejection" }),
    otherwise: Joi.string().allow(null, ""),
  }),
});
export const startServiceSchema = Joi.object({
  customerPresent: Joi.boolean()
    .valid(true)
    .required()
    .messages({
      "any.required": "Please confirm that the customer is present",
      "any.only": "Customer must be present before starting the service",
    }),
});
// The end time is calculated by the server. newDate is optional: without it
// the appointment moves to a new time on the same day.
export const barberRescheduleSchema = Joi.object({
  newDate: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .messages({ "string.pattern.base": "newDate must be YYYY-MM-DD" }),
  newStartTime: Joi.string().pattern(timePattern).required(),
});

export const respondRescheduleSchema = Joi.object({
  action: Joi.string().valid("ACCEPT", "REJECT").required(),
});