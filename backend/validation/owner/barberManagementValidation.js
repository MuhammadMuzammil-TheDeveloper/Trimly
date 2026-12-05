import Joi from "joi";

/*
export const addBarberSchema = Joi.object({
  branchId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.pattern.base": "Invalid Branch ID format",
      "any.required": "Branch ID is required",
    }),
  phoneNumber: Joi.string()
    .pattern(/^\+?[0-9]{11,13}$/)
    .required()
    .messages({
      "string.pattern.base":
        "Please enter a valid phone number (11-13 digits).",
      "any.required": "Phone number is required",
    }),
});
*/
export const addBarberSchema = Joi.object({
  branchId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .optional()
    .messages({
      "string.pattern.base": "Invalid Branch ID format",
    }),

  phoneNumber: Joi.string()
    .pattern(/^\+?[0-9]{11,13}$/)
    .required()
    .messages({
      "string.pattern.base":
        "Please enter a valid phone number (11-13 digits).",
      "any.required": "Phone number is required",
    }),
});
export const removeBarberSchema = Joi.object({
  reason: Joi.string().min(3).required().messages({
    "any.required": "Removal reason is required",
    "string.min": "Reason must be at least 3 characters long",
  }),
});

export const listBarbersQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().trim().allow("").max(100).optional(),
  sortBy: Joi.string()
    .valid("name", "rating", "createdAt", "joinedAt")
    .default("createdAt"),
  sortOrder: Joi.string().valid("asc", "desc").default("desc"),
});

export const barberProfileIdParamSchema = Joi.object({
  barberProfileId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.pattern.base": "Invalid Barber Profile ID format",
    }),
});

export const barberBookingsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  status: Joi.string()
    .valid("PENDING_BARBER", "PENDING_CUSTOMER", "CONFIRMED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED", "EXPIRED", "NO_SHOW")
    .optional(),
});

export const ownerEditScheduleSchema = Joi.object({
  schedule: Joi.array()
    .items(
      Joi.object({
        dayOfWeek: Joi.string()
          .valid("MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY")
          .required(),
        startTime: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).required(),
        endTime: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).required(),
        breakStart: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).allow(null, ""),
        breakEnd: Joi.string().pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/).allow(null, ""),
        isWorkingDay: Joi.boolean().required(),
      })
    )
    .min(1)
    .required(),
});