import Joi from "joi";

const objectId = Joi.string().hex().length(24);
const idList = Joi.string().pattern(/^[a-f\d]{24}(,[a-f\d]{24})*$/i);

// GET /api/customer/barbers/:barberId/suggested-slots
export const suggestedSlotsQuerySchema = Joi.object({
  date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  serviceId: objectId,
  serviceIds: idList,
  preferredTime: Joi.string().pattern(/^([01]\d|2[0-3]):[0-5]\d$/),
  limit: Joi.number().integer().min(1).max(20).default(5),
}).or("serviceId", "serviceIds");
