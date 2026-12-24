import Joi from "joi";
import { scheduleDaysRule } from "../schedule/scheduleDaysRule.js";

const branchIdRule = Joi.string()
  .regex(/^[0-9a-fA-F]{24}$/)
  .required()
  .messages({
    "string.pattern.base": "Invalid Branch ID format",
    "any.required": "Branch ID is required",
  });

export const addBarberSchema = Joi.object({
  branchId: branchIdRule,
  phoneNumber: Joi.string()
    .pattern(/^[0-9]{11}$/)
    .required()
    .messages({
      "string.pattern.base": "Phone number must be exactly 11 digits",
      "any.required": "Phone number is required",
    }),
});

export const ownerBarberModeSchema = Joi.object({
  branchId: branchIdRule,
});

export const removeBarberSchema = Joi.object({
  branchId: branchIdRule,
  reason: Joi.string().min(3).required().messages({
    "any.required": "Removal reason is required",
    "string.min": "Reason must be at least 3 characters long",
  }),
});

export const listBarbersQuerySchema = Joi.object({
  branchId: branchIdRule,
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
  branchId: branchIdRule, // <--- YEH ADD KIYA HAI
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  status: Joi.string()
    .valid(
      "PENDING_BARBER",
      "PENDING_CUSTOMER",
      "CONFIRMED",
      "IN_PROGRESS",
      "COMPLETED",
      "CANCELLED",
      "REJECTED",
      "EXPIRED",
      "NO_SHOW",
    )
    .optional(),
});

export const ownerEditScheduleSchema = Joi.object({
  branchId: branchIdRule,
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
        startTime: Joi.string()
          .pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)
          .required(),
        endTime: Joi.string()
          .pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)
          .required(),
        breakStart: Joi.string()
          .pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)
          .allow(null, ""),
        breakEnd: Joi.string()
          .pattern(/^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/)
          .allow(null, ""),
        isWorkingDay: Joi.boolean().required(),
      }),
    )
    .min(1)
    .custom(scheduleDaysRule)
    .required(),
});

export const setBarberAvailabilitySchema = Joi.object({
  branchId: branchIdRule,
  isAvailable: Joi.boolean().required(),
});

export const setBarberUnavailabilitySchema = Joi.object({
  branchId: branchIdRule,
  isUnavailable: Joi.boolean().required().messages({
    "any.required": "isUnavailable is required",
    "boolean.base": "isUnavailable must be a boolean",
  }),
  unavailableFrom: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .when("isUnavailable", {
      is: true,
      then: Joi.required(),
      otherwise: Joi.optional().allow(null, ""),
    })
    .messages({
      "string.pattern.base": "unavailableFrom must be in YYYY-MM-DD format",
      "any.required":
        "unavailableFrom is required when marking barber unavailable",
    }),
  unavailableTo: Joi.string()
    .pattern(/^\d{4}-\d{2}-\d{2}$/)
    .when("isUnavailable", {
      is: true,
      then: Joi.required(),
      otherwise: Joi.optional().allow(null, ""),
    })
    .messages({
      "string.pattern.base": "unavailableTo must be in YYYY-MM-DD format",
      "any.required":
        "unavailableTo is required when marking barber unavailable",
    }),
  reason: Joi.string()
    .trim()
    .min(3)
    .max(300)
    .when("isUnavailable", {
      is: true,
      then: Joi.required(),
      otherwise: Joi.optional().allow(null, ""),
    })
    .messages({
      "string.min": "Reason must be at least 3 characters long",
      "string.max": "Reason cannot exceed 300 characters",
      "any.required": "Reason is required when marking barber unavailable",
    }),
});

const objectId = (label) =>
  Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .messages({ "string.pattern.base": `Invalid ${label} format` });

const substituteReasonRule = Joi.string().trim().min(3).max(500).required().messages({
  "any.required": "A reason is required",
  "string.empty": "A reason is required",
  "string.min": "Reason must be at least 3 characters long",
  "string.max": "Reason cannot exceed 500 characters",
});

// The owner gives a paid booking to another barber of the salon.
export const substituteBookingSchema = Joi.object({
  branchId: branchIdRule,
  bookingId: objectId("Booking ID").required().messages({
    "any.required": "Booking ID is required",
  }),
  substituteBarberProfileId: objectId("Substitute Barber Profile ID")
    .required()
    .messages({ "any.required": "Substitute Barber Profile ID is required" }),
  reason: substituteReasonRule,
});

// Bookings that need a substitute; with barberProfileId, every upcoming
// booking of that barber.
export const needsSubstituteQuerySchema = Joi.object({
  branchId: branchIdRule,
  barberProfileId: objectId("Barber Profile ID").optional(),
});

export const substituteOptionsQuerySchema = Joi.object({
  branchId: branchIdRule,
});

export const bookingIdParamSchema = Joi.object({
  bookingId: objectId("Booking ID").required(),
});

// The owner cancels a paid booking nobody can serve; the deposit is refunded.
export const ownerCancelBookingSchema = Joi.object({
  branchId: branchIdRule,
  reason: substituteReasonRule,
});
