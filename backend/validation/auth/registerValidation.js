import Joi from "joi";
import { ROLES } from "../../config/role.js";

// ADMIN can never be self-assigned through public registration.
const ALLOWED_PUBLIC_ROLES = [ROLES.CUSTOMER, ROLES.BARBER, ROLES.SALON_OWNER];

const nameValidation = Joi.string()
  .pattern(/^[a-zA-Z\s'-]+$/)
  .required()
  .messages({
    "string.pattern.base":
      "Name can only contain alphabets, spaces, hyphens, and apostrophes",
    "any.required": "Name is required",
  });

export const registerSchema = Joi.object({
  name: nameValidation,
  email: Joi.string().email().required().messages({
    "string.email": "Please enter a valid email address",
    "any.required": "Email is required",
  }),
  phone: Joi.string()
    .pattern(/^\+?[0-9]{11,13}$/)
    .required()
    .messages({
      "string.pattern.base": "Phone number must be between 11 and 13 digits",
      "any.required": "Phone number is required",
    }),
  password: Joi.string().min(6).required().messages({
    "string.min": "Password must be at least 6 characters long",
    "any.required": "Password is required",
  }),
  roles: Joi.array()
    .items(Joi.string().valid(...ALLOWED_PUBLIC_ROLES))
    .optional(),
  cnic: Joi.string()
    .pattern(/^\d{5}-\d{7}-\d$/)
    .when("roles", {
      is: Joi.array().items(Joi.string().valid(ROLES.SALON_OWNER)),
      then: Joi.required(),
      otherwise: Joi.optional(),
    })
    .messages({
      "string.pattern.base": "CNIC must be in format 42101-1234567-8.",
      "any.required": "CNIC is required for salon owners.",
    }),
});
