import Joi from "joi";

export const createSalonSchema = Joi.object({
  name: Joi.string().trim().min(3).max(100).required(),
  address: Joi.string().trim().required(),
  area: Joi.string().trim().required(),
  city: Joi.string().trim().default("Karachi"),
  location: Joi.object({
    type: Joi.string().valid("Point").default("Point"),
    coordinates: Joi.array().items(Joi.number()).length(2).required(), // [lng, lat]
  }).optional(),
  openingHours: Joi.array()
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
        openTime: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/),
        closeTime: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/),
        isClosed: Joi.boolean().default(false),
      }),
    )
    .optional(),
  policy: Joi.object({
    allowBarberToggle: Joi.boolean().default(false),
    maxBreakMinutesPerDay: Joi.number().min(15).default(60),
    minBreakDuration: Joi.number().min(15).default(15),
  }).optional(),
});

export const updatePolicySchema = Joi.object({
  allowBarberToggle: Joi.boolean(),
  maxBreakMinutesPerDay: Joi.number().min(15),
  minBreakDuration: Joi.number().min(15),
}).min(1);

export const branchIdParamSchema = Joi.object({
  branchId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.pattern.base": "Invalid Branch ID format",
      "any.required": "Branch ID is required",
    }),
});