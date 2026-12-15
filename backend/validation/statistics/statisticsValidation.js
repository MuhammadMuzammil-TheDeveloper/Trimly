import Joi from "joi";

const period = Joi.string().valid("week", "month", "year").default("week");

// Barber: GET /api/barber/statistics?period=week
export const barberStatisticsQuerySchema = Joi.object({
  period,
});

// Owner: branchId is mandatory (multi-salon ownership)
export const ownerStatisticsQuerySchema = Joi.object({
  branchId: Joi.string().hex().length(24).required().messages({
    "any.required": "branchId is required",
  }),
  period,
});
