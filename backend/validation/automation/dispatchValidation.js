import Joi from "joi";

// Body of POST /api/internal/m7/dispatch.
export const dispatchSchema = Joi.object({
  version: Joi.number().valid(1).required(),
  eventId: Joi.string().trim().max(120).required(),
});
