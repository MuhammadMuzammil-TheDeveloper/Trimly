import mongoose from "mongoose";

import * as chatRepository from "../../repository/chatRepository.js";

const validateObjectId = (id) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error("INVALID_ID");
  }
};

// Chat rules per booking status.
// CONFIRMED -> read + send (Upcoming), COMPLETED -> read only (Completed).
// Every other status keeps the old rule: no chat access.
export const getChatPermissions = (statusName) => {
  if (statusName === "CONFIRMED") return { canRead: true, canSend: true };
  if (statusName === "COMPLETED") return { canRead: true, canSend: false };
  return { canRead: false, canSend: false };
};

const verifyBookingAccess = async (bookingId, userId) => {
  validateObjectId(bookingId);

  const booking = await chatRepository.findBookingById(
    bookingId,
  );

  if (!booking || !booking.statusId) {
    throw new Error("CHAT_NOT_AVAILABLE");
  }

  if (!getChatPermissions(booking.statusId.name).canRead) {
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

  // Completed bookings are read-only: never create a new conversation.
  if (!conversation && !getChatPermissions(booking.statusId.name).canSend) {
    throw new Error("CONVERSATION_NOT_FOUND");
  }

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

      const obj = conversation.toObject();
      const statusName = obj.bookingId?.statusId?.name || null;
      const { canRead, canSend } = getChatPermissions(statusName);

      if (obj.bookingId) {
        const { statusId, ...bookingFields } = obj.bookingId;
        obj.bookingId = { ...bookingFields, status: statusName };
      }

      return {
        ...obj,
        unreadCount,
        canRead,
        canSend,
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

  // Re-checks the booking status on every send (REST and socket).
  const booking = await verifyBookingAccess(bookingId, userId);

  if (!getChatPermissions(booking.statusId.name).canSend) {
    throw new Error("CHAT_READ_ONLY");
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

  const denied = (reason, bookingStatus = null) => ({
    canChat: false,
    canRead: false,
    canSend: false,
    reason,
    bookingId,
    bookingStatus,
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

  const bookingStatus = booking.statusId?.name || null;
  const { canRead, canSend } = getChatPermissions(bookingStatus);

  if (!canRead) {
    return denied("NOT_CONFIRMED", bookingStatus);
  }

  const conversation =
    await chatRepository.findConversationByBooking(
      bookingId,
    );

  // Nothing to read for a completed booking that never had a chat.
  if (!conversation && !canSend) {
    return denied("NO_CONVERSATION", bookingStatus);
  }

  return {
    canChat: canSend, // kept for older clients
    canRead,
    canSend,
    bookingId: booking._id,
    bookingStatus,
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