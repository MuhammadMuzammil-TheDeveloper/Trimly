import { Server } from "socket.io";
import jwt from "jsonwebtoken";

import {
  getOrCreateConversation,
  sendMessage,
} from "../services/chat/chatService.js";
import * as salonChatService from "../services/chat/salonChatService.js";
import { broadcastSalonMessage } from "../services/chat/salonChatEvents.js";

let io;

export const initializeSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"],
    },
  });

  // ======================================
  // SOCKET AUTHENTICATION
  // ======================================

  io.use((socket, next) => {
    try {
      const token = socket.handshake.auth?.token;

      if (!token) {
        return next(
          new Error("Authentication token missing"),
        );
      }

      const decoded = jwt.verify(
        token,
        process.env.JWT_ACCESS_SECRET,
      );

      socket.user = {
        id: decoded.id,
        email: decoded.email,
        roles: decoded.roles || [],
      };

      next();
    } catch (error) {
      next(new Error("Invalid or expired token"));
    }
  });

  // ======================================
  // CONNECTION
  // ======================================

  io.on("connection", (socket) => {
    console.log(
      "Authenticated socket connected:",
      socket.user.id,
    );

    // Every authenticated user gets a private room
    socket.join(`user:${socket.user.id}`);

    // Preserve existing barber room
    if (socket.user.roles.includes("BARBER")) {
      socket.join(`barber:${socket.user.id}`);
    }

    // ======================================
    // JOIN BOOKING CHAT
    // ======================================

    socket.on(
      "join_booking_chat",
      async (data, callback) => {
        try {
          const { bookingId } = data || {};

          const conversation =
            await getOrCreateConversation(
              bookingId,
              socket.user.id,
            );

          const room = `booking:${bookingId}`;

          await socket.join(room);

          const response = {
            success: true,
            conversationId: conversation._id,
            bookingId,
          };

          if (typeof callback === "function") {
            callback(response);
          }

          console.log(
            `${socket.user.id} joined ${room}`,
          );
        } catch (error) {
          if (typeof callback === "function") {
            callback({
              success: false,
              message: error.message,
            });
          }
        }
      },
    );

    // ======================================
    // SEND REAL-TIME MESSAGE
    // ======================================

    socket.on(
      "send_message",
      async (data, callback) => {
        try {
          const { bookingId, text } = data || {};

          // Must have joined the authorized booking room
          if (!socket.rooms.has(`booking:${bookingId}`)) {
            throw new Error("CHAT_ROOM_NOT_JOINED");
          }

          const result = await sendMessage(
            bookingId,
            socket.user.id,
            text,
          );

          const recipientId =
            result.conversation.participants.find(
              (participant) =>
                participant.toString() !== socket.user.id,
            );

          const payload = {
            bookingId,
            conversationId: result.conversation._id,
            message: result.message,
          };

          // Send to other users in booking room
          socket.to(`booking:${bookingId}`).emit(
            "receive_message",
            payload,
          );

          // Private notification to recipient
          io.to(`user:${recipientId}`).emit(
            "new_message_notification",
            {
              bookingId,
              conversationId: result.conversation._id,
              senderId: socket.user.id,
              message: result.message,
            },
          );

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Message sent successfully",
              data: result.message,
            });
          }
        } catch (error) {
          if (typeof callback === "function") {
            callback({
              success: false,
              message: error.message,
            });
          }
        }
      },
    );

    // ======================================
    // LEAVE BOOKING CHAT
    // ======================================

    socket.on(
      "leave_booking_chat",
      async (data, callback) => {
        try {
          const { bookingId } = data || {};

          await socket.leave(`booking:${bookingId}`);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Chat room left successfully",
            });
          }
        } catch (error) {
          if (typeof callback === "function") {
            callback({
              success: false,
              message: error.message,
            });
          }
        }
      },
    );

    // ======================================
    // CUSTOMER-SALON CHAT
    // ======================================
    const reply = (callback, body) => {
      if (typeof callback === "function") callback(body);
    };
    const onSalonEvent = (event, handler) => {
      socket.on(event, async (data, callback) => {
        try {
          reply(callback, { success: true, data: await handler(data || {}) });
        } catch (error) {
          reply(callback, { success: false, message: error.message });
        }
      });
    };

    onSalonEvent("salon:join", async ({ conversationId }) => {
      await salonChatService.assertMember(socket.user.id, conversationId);
      await socket.join(`salon:${conversationId}`);
      return { conversationId };
    });

    onSalonEvent("salon:send", async ({ conversationId, clientMessageId, text }) => {
      const result = await salonChatService.sendMessage(socket.user.id, conversationId, {
        clientMessageId,
        text,
      });
      broadcastSalonMessage(io, result);
      return result.message;
    });

    onSalonEvent("salon:leave", async ({ conversationId }) => {
      await socket.leave(`salon:${conversationId}`);
      return { conversationId };
    });

    socket.on("disconnect", () => {
      console.log(
        "Socket disconnected:",
        socket.user.id,
      );
    });
  });

  console.log("Socket.IO initialized");

  return io;
};

export const getIO = () => {
  if (!io) {
    throw new Error(
      "Socket.IO has not been initialized",
    );
  }

  return io;
};