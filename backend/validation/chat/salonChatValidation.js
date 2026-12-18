import Joi from "joi";

const objectId = Joi.string().hex().length(24);

export const openConversationSchema = Joi.object({
  bookingId: objectId.required(),
});

export const listConversationsQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(10),
});

export const messagesQuerySchema = Joi.object({
  after: Joi.number().integer().min(0),
  before: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
}).oxor("after", "before");

export const sendMessageSchema = Joi.object({
  clientMessageId: Joi.string().trim().max(100).required(),
  text: Joi.string().trim().min(1).max(1000).required(),
});

export const readSchema = Joi.object({
  throughSequence: Joi.number().integer().min(0).required(),
});

export const blockSchema = Joi.object({
  blocked: Joi.boolean().required(),
});

export const reportSchema = Joi.object({
  messageId: objectId.required(),
  reason: Joi.string().trim().min(3).max(500).required(),
});
