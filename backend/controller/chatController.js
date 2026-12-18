import * as chatService from "../services/chat/chatService.js";
import { getIO } from "../config/socket.js";

const handleError = (res, error) => {
  const errors = {
    INVALID_ID: [400, "Invalid ID"],
    CHAT_NOT_AVAILABLE: [403, "Chat is only available for confirmed or completed bookings"],
    CHAT_ACCESS_DENIED: [403, "You are not a participant of this booking"],
    CHAT_READ_ONLY: [403, "This booking is completed. Messages can no longer be sent"],
    CONVERSATION_NOT_FOUND: [404, "No conversation exists for this booking"],
    BOOKING_NOT_FOUND: [404, "Booking not found"],
    CONVERSATION_CREATION_FAILED: [500, "Unable to create conversation"],
    MESSAGE_REQUIRED: [400, "Message is required"],
    MESSAGE_TOO_LONG: [400, "Message cannot exceed 1000 characters"],
  };

  const [status, message] = errors[error.message] || [
    500,
    "Internal server error",
  ];

  if (status === 500) {
    console.error("Chat Error:", error);
  }

  return res.status(status).json({
    success: false,
    message,
    error: {
      code: errors[error.message] ? error.message : "SERVER_ERROR",
      message,
    },
  });
};

// ======================================
// CREATE / GET CONVERSATION
// ======================================

export const createConversation = async (req, res) => {
  try {
    const conversation = await chatService.getOrCreateConversation(
      req.params.bookingId,
      req.user.id,
    );

    return res.status(200).json({
      success: true,
      message: "Conversation retrieved successfully",
      data: conversation,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ======================================
// GET MY CONVERSATIONS
// ======================================

export const getMyConversations = async (req, res) => {
  try {
    const conversations = await chatService.getMyConversations(req.user.id);

    return res.status(200).json({
      success: true,
      message: "Conversations retrieved successfully",
      data: conversations,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ======================================
// GET CHAT HISTORY
// ======================================

export const getChatHistory = async (req, res) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);

    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(req.query.limit, 10) || 30),
    );

    const data = await chatService.getChatHistory(
      req.params.bookingId,
      req.user.id,
      page,
      limit,
    );

    return res.status(200).json({
      success: true,
      message: "Chat history retrieved successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ======================================
// SEND MESSAGE
// ======================================

export const sendMessage = async (req, res) => {
  try {
    const { text } = req.body;

    const data = await chatService.sendMessage(
      req.params.bookingId,
      req.user.id,
      text,
    );

    const recipientId = data.conversation.participants.find(
      (participant) => participant.toString() !== req.user.id,
    );

    const io = getIO();

    const payload = {
      bookingId: req.params.bookingId,
      conversationId: data.conversation._id,
      message: data.message,
    };

    io.to(`booking:${req.params.bookingId}`).emit("receive_message", payload);

    io.to(`user:${recipientId}`).emit("new_message_notification", {
      bookingId: req.params.bookingId,
      conversationId: data.conversation._id,
      senderId: req.user.id,
      message: data.message,
    });

    return res.status(201).json({
      success: true,
      message: "Message sent successfully",
      data: data.message,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ======================================
// MARK AS READ
// ======================================

export const markAsRead = async (req, res) => {
  try {
    const data = await chatService.markAsRead(
      req.params.bookingId,
      req.user.id,
    );

    const io = getIO();

    io.to(`booking:${req.params.bookingId}`).emit("messages_read", {
      bookingId: req.params.bookingId,
      conversationId: data.conversationId,
      readerId: req.user.id,
    });

    return res.status(200).json({
      success: true,
      message: "Messages marked as read",
      data,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ======================================
// CHECK CHAT ACCESS
// ======================================

export const getChatAccess = async (req, res) => {
  try {
    const data = await chatService.getChatAccess(
      req.params.bookingId,
      req.user.id,
    );

    return res.status(200).json({
      success: true,
      message: "Chat access checked successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error);
  }
};

// ======================================
// GET BOOKING DETAILS
// ======================================

export const getBookingDetails = async (req, res) => {
  try {
    const data = await chatService.getBookingDetails(
      req.params.bookingId,
      req.user.id,
    );

    return res.status(200).json({
      success: true,
      message: "Booking details retrieved successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error);
  }
};
