import { getIO } from "../../config/socket.js";
import * as chatRepository from "../../repository/chatRepository.js";
import { getChatPermissions } from "./chatService.js";

// Tells both participants (and anyone in the booking room) that the chat
// permissions of a booking changed, e.g. it was completed and is now read-only.
// Never throws: a socket problem must not fail the booking operation.
export const emitChatStatusUpdated = async (bookingId, bookingStatus) => {
  try {
    const conversation =
      await chatRepository.findConversationByBooking(bookingId);

    if (!conversation) return;

    const { canRead, canSend } = getChatPermissions(bookingStatus);

    const payload = {
      bookingId: String(bookingId),
      conversationId: conversation._id,
      bookingStatus,
      canRead,
      canSend,
    };

    const io = getIO();

    io.to(`booking:${bookingId}`).emit("booking_chat_status_updated", payload);

    for (const participantId of conversation.participants) {
      io.to(`user:${participantId}`).emit(
        "booking_chat_status_updated",
        payload,
      );
    }
  } catch (error) {
    console.error("emitChatStatusUpdated failed:", error.message);
  }
};
