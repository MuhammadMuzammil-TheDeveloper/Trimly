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