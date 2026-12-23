import Joi from "joi";

const timePattern = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

export const createBookingSchema = Joi.object({
  barberProfileId: Joi.string()
    .required()
    .messages({ "any.required": "Barber ID is required" }),
  serviceIds: Joi.array()
    .items(Joi.string())
    .min(1)
    .required()
    .messages({ "any.required": "At least one service is required" }),
  date: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .required()
    .messages({ "string.pattern.base": "Date must be YYYY-MM-DD" }),
  startTime: Joi.string()
    .pattern(timePattern)
    .required()
    .messages({ "string.pattern.base": "Time must be HH:MM" }),
  // The total the customer was shown. If the price changed since, the request
  // is refused with PRICE_CHANGED and the app asks for a fresh quote.
  expectedTotalAmount: Joi.number().min(0),
  // Spending loyalty points: both come from POST /api/bookings/quote.
  quoteId: Joi.string().hex().length(24),
  redeemPoints: Joi.number().integer().min(1),
}).and("quoteId", "redeemPoints");

export const offPeakBookingSchema = createBookingSchema; // Same fields for off-peak

export const bookingQuoteSchema = Joi.object({
  barberProfileId: Joi.string().hex().length(24).required(),
  serviceIds: Joi.array().items(Joi.string().hex().length(24)).min(1).unique().required(),
  date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/),
  startTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/),
  redeemPoints: Joi.number().integer().min(0).default(0),
});
