import Joi from "joi";

export const listServicesQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().trim().allow("").max(100).optional(),
  categoryId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .optional(),
  isActive: Joi.boolean().optional(),
});

export const serviceIdParamSchema = Joi.object({
  serviceId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .required()
    .messages({
      "string.pattern.base": "Invalid Service ID format",
    }),
});

export const createServiceSchema = Joi.object({
  name: Joi.string().trim().min(3).max(100).required().messages({
    "string.empty": "Service name is required",
    "string.min": "Service name must be at least 3 characters",
  }),
  description: Joi.string().trim().allow("").max(500).optional(),
  price: Joi.number().min(50).max(50000).required().messages({
    "number.min": "Price must be at least 50 PKR",
    "number.max": "Price cannot exceed 50,000 PKR",
  }),
  durationMinutes: Joi.number().integer().min(5).max(240).required().messages({
    "number.min": "Duration must be at least 5 minutes",
    "number.max": "Duration cannot exceed 240 minutes",
  }),
  discountPercentage: Joi.number().min(0).max(70).default(0),
  categoryId: Joi.string().regex(/^[0-9a-fA-F]{24}$/).required().messages({
    "string.pattern.base": "Invalid Category ID format",
  }),
  isActive: Joi.boolean().default(true),
});

export const updateServiceSchema = Joi.object({
  name: Joi.string().trim().min(3).max(100).optional(),
  description: Joi.string().trim().allow("").max(500).optional(),
  price: Joi.number().min(50).max(50000).optional(),
  durationMinutes: Joi.number().integer().min(5).max(240).optional(),
  discountPercentage: Joi.number().min(0).max(70).optional(),
  categoryId: Joi.string().regex(/^[0-9a-fA-F]{24}$/).optional(),
  isActive: Joi.boolean().optional(),
});