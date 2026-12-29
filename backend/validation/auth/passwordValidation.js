import Joi from "joi";

const newPasswordRule = Joi.string().min(6).required().messages({
  "string.min": "Password must be at least 6 characters long",
  "any.required": "New password is required",
});

export const forgotPasswordSchema = Joi.object({
  email: Joi.string().email().required().messages({
    "string.email": "Please enter a valid email address",
    "any.required": "Email is required",
  }),
});

export const resetPasswordSchema = Joi.object({
  email: Joi.string().email().required().messages({
    "string.email": "Please enter a valid email address",
    "any.required": "Email is required",
  }),
  token: Joi.string().pattern(/^\d{6}$/).required().messages({
    "string.pattern.base": "The reset code is 6 digits",
    "any.required": "Reset code is required",
  }),
  newPassword: newPasswordRule,
});

export const updatePasswordSchema = Joi.object({
  currentPassword: Joi.string().required().messages({
    "any.required": "Current password is required",
    "string.empty": "Current password is required",
  }),
  newPassword: newPasswordRule,
});