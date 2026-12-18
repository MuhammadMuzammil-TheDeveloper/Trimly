// Socket delivery for salon chat, shared by the REST and socket send paths.
export const broadcastSalonMessage = (io, { message, recipientId, duplicate }) => {
  if (duplicate) return;
  // Socket.IO delivers once to a socket that is in both rooms.
  io.to(`salon:${message.conversationId}`)
    .to(`user:${recipientId}`)
    .emit("salon:message", message);
};

export const broadcastSalonRead = (io, { conversationId, throughSequence, recipientId }) => {
  io.to(`salon:${conversationId}`)
    .to(`user:${recipientId}`)
    .emit("salon:read", { conversationId, throughSequence });
};
