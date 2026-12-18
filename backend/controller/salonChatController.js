import * as salonChatService from "../services/chat/salonChatService.js";
import {
  broadcastSalonMessage,
  broadcastSalonRead,
} from "../services/chat/salonChatEvents.js";
import { getIO } from "../config/socket.js";

const ERRORS = {
  BOOKING_NOT_FOUND: [404, "Booking not found"],
  CONVERSATION_NOT_FOUND: [404, "Conversation not found"],
  MESSAGE_NOT_FOUND: [404, "Message not found"],
  CHAT_NOT_AVAILABLE: [403, "Salon chat opens once a booking is confirmed"],
  CHAT_BLOCKED: [403, "Messages are blocked in this conversation"],
  RATE_LIMITED: [429, "Too many messages. Please wait a minute."],
  INVALID_CURSOR: [400, "Use either after or before, not both"],
  MESSAGE_REQUIRED: [400, "Message is required"],
  MESSAGE_TOO_LONG: [400, "Message cannot exceed 1000 characters"],
  CLIENT_MESSAGE_ID_REQUIRED: [400, "clientMessageId is required"],
};

// REST must still work when Socket.IO is not running (tests, scripts).
const safeBroadcast = (emit) => {
  try {
    emit(getIO());
  } catch (error) {
    console.error("Salon chat broadcast skipped:", error.message);
  }
};

const handle = (status, action) => async (req, res) => {
  try {
    const data = await action(req, res);
    return res.status(status).json({ success: true, data });
  } catch (error) {
    const known = ERRORS[error.message];
    if (!known) console.error("Salon chat error:", error);
    const [code, message] = known || [500, "Internal server error"];
    return res.status(code).json({
      success: false,
      message,
      error: { code: known ? error.message : "SERVER_ERROR", message },
    });
  }
};

export const openConversation = handle(200, (req) =>
  salonChatService.openConversation(req.user.id, req.body.bookingId),
);

export const listConversations = handle(200, (req, res) =>
  salonChatService.listConversations(req.user.id, res.locals.validatedQuery),
);

export const getMessages = handle(200, (req, res) =>
  salonChatService.getMessages(
    req.user.id,
    req.params.conversationId,
    res.locals.validatedQuery,
  ),
);

export const sendMessage = handle(201, async (req) => {
  const result = await salonChatService.sendMessage(
    req.user.id,
    req.params.conversationId,
    req.body,
  );
  safeBroadcast((io) => broadcastSalonMessage(io, result));
  return result.message;
});

export const markRead = handle(200, async (req) => {
  const { result, recipientId } = await salonChatService.markRead(
    req.user.id,
    req.params.conversationId,
    req.body.throughSequence,
  );
  safeBroadcast((io) =>
    broadcastSalonRead(io, {
      conversationId: result.conversationId,
      throughSequence: result.throughSequence,
      recipientId,
    }),
  );
  return result;
});

export const blockConversation = handle(200, (req) =>
  salonChatService.setBlocked(req.user.id, req.params.conversationId, req.body.blocked),
);

export const reportConversation = handle(201, (req) =>
  salonChatService.reportMessage(req.user.id, req.params.conversationId, req.body),
);
