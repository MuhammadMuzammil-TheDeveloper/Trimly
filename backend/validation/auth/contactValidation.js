import Joi from "joi";

const currentPassword = Joi.string().required().messages({
  "any.required": "Current password is required",
  "string.empty": "Current password is required",
});

const newPhone = Joi.string().pattern(/^0[0-9]{10}$/).required().messages({
  "string.pattern.base": "Phone number must be 11 digits, like 03001234567",
  "any.required": "New phone number is required",
});

export const emailChangeRequestSchema = Joi.object({
  newEmail: Joi.string().email().required().messages({
    "string.email": "Please enter a valid email address",
    "any.required": "New email is required",
  }),
  currentPassword,
});

export const emailChangeVerifySchema = Joi.object({
  code: Joi.string().pattern(/^\d{6}$/).required().messages({
    "string.pattern.base": "The code is 6 digits",
    "any.required": "Code is required",
  }),
});

export const phoneChangeRequestSchema = Joi.object({ newPhone, currentPassword });

export const phoneChangeVerifySchema = Joi.object({
  newPhone,
  currentPassword,
  idToken: Joi.string().required().messages({
    "any.required": "Firebase token is required",
  }),
});
