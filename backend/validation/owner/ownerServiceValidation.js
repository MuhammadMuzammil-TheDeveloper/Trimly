import Joi from "joi";

const branchIdRule = Joi.string()
  .regex(/^[0-9a-fA-F]{24}$/)
  .required()
  .messages({
    "string.pattern.base": "Invalid Branch ID format",
  });

export const listServicesQuerySchema = Joi.object({
  branchId: branchIdRule,
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
  search: Joi.string().trim().allow("").max(100).optional(),
  categoryId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .optional(),
  isActive: Joi.boolean().optional(),
});

export const createServiceSchema = Joi.object({
  branchId: branchIdRule,
  name: Joi.string().trim().min(3).max(100).required(),
  description: Joi.string().trim().allow("").max(500).optional(),
  price: Joi.number().min(50).max(50000).required(),
  durationMinutes: Joi.number().integer().min(5).max(240).required(),
  discountPercentage: Joi.number().min(0).max(70).default(0),
  // Left out: the service goes into the salon's default "General" category.
  categoryId: Joi.string()
    .regex(/^[0-9a-fA-F]{24}$/)
    .optional(),
  isActive: Joi.boolean().default(true),
});

export const updateServiceSchema = Joi.object({
  branchId: branchIdRule,
  name: Joi.string().trim().min(3).max(100).optional(),
  description: Joi.string().trim().allow("").max(500).optional(),
  price: Joi.number().min(50).max(50000).optional(),
  durationMinutes: Joi.number().integer().min(5).max(240).optional(),
  discountPercentage: Joi.number().min(0).max(70).optional(),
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
