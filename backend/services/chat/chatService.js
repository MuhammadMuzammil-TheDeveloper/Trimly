import mongoose from "mongoose";

import * as chatRepository from "../../repository/chatRepository.js";

const validateObjectId = (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error("INVALID_ID");
  }
};
const verifyBookingAccess = async (bookingId, userId) => {
  validateObjectId(bookingId);

  const booking = await chatRepository.findBookingById(
    bookingId,
  );

  if (!booking || !booking.statusId) {
    throw new Error("CHAT_NOT_AVAILABLE");
  }

  const customerId = booking.customerId.toString();
  const barberId = booking.barberId.toString();

  if (
    customerId !== userId.toString() &&
    barberId !== userId.toString()
  ) {
    throw new Error("CHAT_ACCESS_DENIED");
  }

  return booking;
};

// ======================================
// GET OR CREATE CONVERSATION
// ======================================

export const getOrCreateConversation = async (
  bookingId,
  userId,
) => {
  const booking = await verifyBookingAccess(
    bookingId,
    userId,
  );

  let conversation =
    await chatRepository.findConversationByBooking(
      bookingId,
    );

  if (!conversation) {
    try {
      conversation = await chatRepository.createConversation({
        bookingId: booking._id,
        participants: [
          booking.customerId,
          booking.barberId,
        ],
        branchId: booking.branchId,
      });
    } catch (error) {
      if (error.code === 11000) {
        conversation =
          await chatRepository.findConversationByBooking(
            bookingId,
          );
      } else {
        throw error;
      }
    }
  }

  if (!conversation) {
    throw new Error("CONVERSATION_CREATION_FAILED");
  }

  return conversation;
};

// ======================================
// GET MY CONVERSATIONS
// ======================================

export const getMyConversations = async (userId) => {
  const conversations =
    await chatRepository.findUserConversations(userId);

  return Promise.all(
    conversations.map(async (conversation) => {
      const unreadCount =
        await chatRepository.countUnreadMessages(
          conversation._id,
          userId,
        );

      return {
        ...conversation.toObject(),
        unreadCount,
      };
    }),
  );
};

// ======================================
// GET CHAT HISTORY
// ======================================

export const getChatHistory = async (
  bookingId,
  userId,
  page = 1,
  limit = 30,
) => {
  const conversation = await getOrCreateConversation(
    bookingId,
    userId,
  );

  const messages = await chatRepository.findMessages(
    conversation._id,
    page,
    limit,
  );

  const totalMessages =
    await chatRepository.countMessages(conversation._id);

  return {
    conversation,
    messages: messages.reverse(),
    pagination: {
      page,
      limit,
      totalMessages,
      totalPages: Math.ceil(totalMessages / limit),
    },
  };
};

// ======================================
// SEND MESSAGE
// ======================================

export const sendMessage = async (
  bookingId,
  userId,
  text,
) => {
  const cleanText = text?.trim();

  if (!cleanText) {
    throw new Error("MESSAGE_REQUIRED");
  }

  if (cleanText.length > 1000) {
    throw new Error("MESSAGE_TOO_LONG");
  }

  const conversation = await getOrCreateConversation(
    bookingId,
    userId,
  );

  const message = await chatRepository.createMessage({
    conversationId: conversation._id,
    senderId: userId,
    text: cleanText,
    messageType: "TEXT",
  });

  await chatRepository.updateLastMessage(
    conversation._id,
    cleanText,
  );

  return {
    conversation,
    message,
  };
};

// ======================================
// MARK MESSAGES AS READ
// ======================================

export const markAsRead = async (
  bookingId,
  userId,
) => {
  const conversation = await getOrCreateConversation(
    bookingId,
    userId,
  );

  const result = await chatRepository.markMessagesAsRead(
    conversation._id,
    userId,
  );

  return {
    conversationId: conversation._id,
    modifiedCount: result.modifiedCount,
  };
};

// ======================================
// CHECK CHAT ACCESS
// ======================================

export const getChatAccess = async (bookingId, userId) => {
  validateObjectId(bookingId);

  const denied = (reason) => ({
    canChat: false,
    reason,
    bookingId,
    conversationId: null,
  });

  const booking = await chatRepository.findBookingById(
    bookingId,
  );

  if (!booking) {
    return denied("BOOKING_NOT_FOUND");
  }

  const isParticipant =
    booking.customerId.toString() === userId.toString() ||
    booking.barberId.toString() === userId.toString();

  if (!isParticipant) {
    return denied("NOT_PARTICIPANT");
  }

  if (!booking.statusId) {
    return denied("NOT_CONFIRMED");
  }

  const conversation =
    await chatRepository.findConversationByBooking(
      bookingId,
    );

  return {
    canChat: true,
    bookingId: booking._id,
    conversationId: conversation?._id || null,
  };
};

// ======================================
// GET BOOKING DETAILS
// ======================================

export const getBookingDetails = async (
  bookingId,
  userId,
) => {
  await verifyBookingAccess(bookingId, userId);

  const booking =
    await chatRepository.findBookingDetailsById(
      bookingId,
    );

  if (!booking) {
    throw new Error("CHAT_NOT_AVAILABLE");
  }

  return {
    bookingId: booking._id,
    appointmentCode: booking.appointmentCode,

    status: booking.statusId?.name || null,

    customer: booking.customerId,
    barber: booking.barberId,

    branch: booking.branchId,

    services: booking.services,

    bookingDate: booking.bookingDate,
    startTime: booking.startTime,
    endTime: booking.endTime,

    totalAmount: booking.totalAmount,
    depositAmount: booking.depositAmount,

    isOffPeakBooking: booking.isOffPeakBooking,
  };
};