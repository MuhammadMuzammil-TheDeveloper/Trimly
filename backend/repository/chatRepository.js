import Booking from "../model/bookingModel.js";
import Conversation from "../model/conversationModel.js";
import Message from "../model/messageModel.js";

export const findBookingById = async (bookingId) => {
  return Booking.findOne({
    _id: bookingId,
    deletedAt: null
  }).populate({
    path: "statusId",
    match: { type: "BOOKING", deletedAt: null },
    select: "name type",
  });
};

export const findConversationByBooking = async (bookingId) => {
  return Conversation.findOne({
    bookingId,
    deletedAt: null,
  });
};

export const createConversation = async (data) => {
  return Conversation.create(data);
};

export const findUserConversations = async (userId) => {
  return Conversation.find({
    participants: userId,
    type: { $ne: "SALON" },
    deletedAt: null,
  })
    .populate("participants", "name profilePhoto roles")
    .populate({
      path: "bookingId",
      select: "appointmentCode bookingDate startTime endTime statusId",
      populate: {
        path: "statusId",
        match: { type: "BOOKING", deletedAt: null },
        select: "name",
      },
    })
    .sort({ lastMessageAt: -1 });
};

export const findMessages = async (
  conversationId,
  page,
  limit,
) => {
  return Message.find({
    conversationId,
    deletedAt: null,
  })
    .populate("senderId", "name profilePhoto roles")
    .sort({ createdAt: -1 })
    .skip((page - 1) * limit)
    .limit(limit);
};

export const countMessages = async (conversationId) => {
  return Message.countDocuments({
    conversationId,
    deletedAt: null,
  });
};

export const createMessage = async (data) => {
  return Message.create(data);
};

export const updateLastMessage = async (
  conversationId,
  text,
) => {
  return Conversation.findByIdAndUpdate(
    conversationId,
    {
      lastMessage: text,
      lastMessageAt: new Date(),
    },
    { new: true },
  );
};

export const markMessagesAsRead = async (
  conversationId,
  userId,
) => {
  return Message.updateMany(
    {
      conversationId,
      senderId: { $ne: userId },
      isRead: false,
      deletedAt: null,
    },
    {
      $set: { isRead: true },
    },
  );
};
export const findConversationById = async (conversationId) => {
  return Conversation.findOne({
    _id: conversationId,
    deletedAt: null,
  });
};

export const countUnreadMessages = async (
  conversationId,
  userId,
) => {
  return Message.countDocuments({
    conversationId,
    senderId: { $ne: userId },
    isRead: false,
    deletedAt: null,
  });
};



// ======================================
// GET COMPLETE BOOKING DETAILS
// ======================================

export const findBookingDetailsById = async (
  bookingId,
) => {
  return Booking.findOne({
    _id: bookingId,
    deletedAt: null,
  })
    .populate({
      path: "statusId",
      match: { type: "BOOKING", deletedAt: null },
      select: "name type",
    })
    .populate({
      path: "customerId",
      select: "name email profilePhoto roles",
    })
    .populate({
      path: "barberId",
      select: "name email profilePhoto roles",
    })
    .populate({
      path: "branchId",
      select: "name address area city",
    });
};
// The booking chat follows the booking: the old barber leaves it, the new one
// joins. Messages stay in the thread.
export const replaceBookingParticipant = async (bookingId, oldUserId, newUserId) => {
  const conversation = await Conversation.findOne({ bookingId, deletedAt: null });
  if (!conversation) return null;
  conversation.participants = conversation.participants.filter(
    (id) => String(id) !== String(oldUserId),
  );
  if (!conversation.participants.some((id) => String(id) === String(newUserId))) {
    conversation.participants.push(newUserId);
  }
  return conversation.save();
};
