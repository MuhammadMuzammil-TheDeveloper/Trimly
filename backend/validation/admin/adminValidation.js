import Joi from "joi";
import {
  ALL_SALON_APPROVAL_STATUSES,
  REJECTION_REASON_MAX_LENGTH,
} from "../../config/salonApproval.js";

export const adminLoginSchema = Joi.object({
  identifier: Joi.string().trim().optional(),
  email: Joi.string().trim().email().optional().messages({
    "string.email": "Please enter a valid email address",
  }),
  phone: Joi.string().trim().optional(),
  password: Joi.string().required().messages({
    "any.required": "Password is required",
    "string.empty": "Password is required",
  }),
})
  .or("identifier", "email", "phone")
  .messages({
    "object.missing": "Email or phone is required",
  });

export const adminLogoutSchema = Joi.object({
  refreshToken: Joi.string().required().messages({
    "any.required": "Refresh token is required",
    "string.empty": "Refresh token is required",
  }),
});

export const salonRequestIdParamSchema = Joi.object({
  id: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.pattern.base": "Invalid salon request ID format",
      "any.required": "Salon request ID is required",
    }),
});

export const listSalonRequestsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(50).default(10),
  status: Joi.string()
    .uppercase()
    .valid("ALL", ...ALL_SALON_APPROVAL_STATUSES)
    .default("ALL")
    .messages({
      "any.only": `Status must be one of: ALL, ${ALL_SALON_APPROVAL_STATUSES.join(", ")}`,
    }),
  search: Joi.string().trim().max(100).allow("").optional(),
});

export const rejectSalonRequestSchema = Joi.object({
  reason: Joi.string()
    .trim()
    .min(3)
    .max(REJECTION_REASON_MAX_LENGTH)
    .required()
    .messages({
      "any.required": "Rejection reason is required",
      "string.empty": "Rejection reason is required",
      "string.min": "Rejection reason must be at least 3 characters",
      "string.max": `Rejection reason cannot exceed ${REJECTION_REASON_MAX_LENGTH} characters`,
    }),
});
