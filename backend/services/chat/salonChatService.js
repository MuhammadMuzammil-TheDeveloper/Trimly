import mongoose from "mongoose";
import * as repo from "../../repository/salonChatRepository.js";

export const MAX_TEXT_LENGTH = 1000;
export const MAX_MESSAGES_PER_MINUTE = 30;

// A salon thread opens from a booking that reached the salon.
const CHAT_BOOKING_STATUSES = ["CONFIRMED", "IN_PROGRESS", "COMPLETED"];

const fail = (code) => {
  throw new Error(code);
};

const validId = (id, code) => {
  if (!mongoose.isValidObjectId(id)) fail(code);
};

const readField = (role) =>
  role === "CUSTOMER" ? "customerReadSequence" : "salonReadSequence";

// Membership is checked on every call: the customer, or the CURRENT salon owner.
export const assertMember = async (userId, conversationId) => {
  validId(conversationId, "CONVERSATION_NOT_FOUND");
  const conversation = await repo.findConversation(conversationId);
  if (!conversation) fail("CONVERSATION_NOT_FOUND");
  const branch = await repo.findBranch(conversation.branchId);
  if (!branch) fail("CONVERSATION_NOT_FOUND");

  const me = String(userId);
  if (String(conversation.customerId) === me) {
    return { conversation, branch, role: "CUSTOMER", recipientId: branch.ownerId };
  }
  if (String(branch.ownerId) === me) {
    return { conversation, branch, role: "SALON_OWNER", recipientId: conversation.customerId };
  }
  // Same answer as "missing" so IDs cannot be probed.
  return fail("CONVERSATION_NOT_FOUND");
};

const toPublicMessage = (m) => ({
  _id: String(m._id),
  conversationId: String(m.conversationId),
  clientMessageId: m.clientMessageId,
  sequence: m.sequence,
  senderRole: m.senderRole,
  text: m.text,
  createdAt: m.createdAt,
});

const toSummary = async (conversation, branch, role, userId) => {
  const blockedBy = (conversation.blockedBy || []).map(String);
  const [unreadCount, last, counterpartName] = await Promise.all([
    repo.countUnread(conversation._id, conversation[readField(role)] || 0, role),
    repo.findLastMessage(conversation._id),
    role === "CUSTOMER" ? branch.name : repo.findUserName(conversation.customerId),
  ]);
  return {
    _id: String(conversation._id),
    branchId: String(conversation.branchId),
    branchName: branch.name,
    counterpartName,
    canSend: blockedBy.length === 0,
    // true only when the CALLER has blocked the thread
    isBlocked: blockedBy.includes(String(userId)),
    unreadCount,
    ...(last && { lastMessage: { text: last.text, createdAt: last.createdAt } }),
  };
};

export const openConversation = async (customerId, bookingId) => {
  validId(bookingId, "BOOKING_NOT_FOUND");
  const booking = await repo.findCustomerBooking(bookingId, customerId);
  if (!booking) fail("BOOKING_NOT_FOUND");
  if (!CHAT_BOOKING_STATUSES.includes(booking.statusId?.name)) fail("CHAT_NOT_AVAILABLE");
  const branch = await repo.findBranch(booking.branchId);
  if (!branch) fail("BOOKING_NOT_FOUND");

  let conversation = await repo.findSalonConversation(customerId, branch._id);
  if (!conversation) {
    try {
      conversation = await repo.createConversation({
        customerId,
        branchId: branch._id,
        participants: [customerId, branch.ownerId],
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      conversation = await repo.findSalonConversation(customerId, branch._id);
    }
  }
  return toSummary(conversation, branch, "CUSTOMER", customerId);
};

// Threads the caller can see, as the customer and/or as a salon owner.
const scopeFor = async (userId) => {
  const branches = await repo.findBranchesOfOwner(userId);
  return {
    filter: {
      $or: [{ customerId: userId }, { branchId: { $in: branches.map((b) => b._id) } }],
    },
  };
};

const roleOf = (conversation, userId) =>
  String(conversation.customerId) === String(userId) ? "CUSTOMER" : "SALON_OWNER";

export const listConversations = async (userId, { page = 1, limit = 10 } = {}) => {
  const { filter } = await scopeFor(userId);
  const { items, total } = await repo.findConversations(filter, {
    skip: (page - 1) * limit,
    limit,
  });
  const conversations = [];
  for (const conversation of items) {
    const branch = await repo.findBranch(conversation.branchId);
    if (!branch) continue;
    conversations.push(
      await toSummary(conversation, branch, roleOf(conversation, userId), userId),
    );
  }
  return { conversations, page, limit, total, totalPages: Math.ceil(total / limit) };
};

export const getMessages = async (userId, conversationId, { after, before, limit = 20 }) => {
  if (after !== undefined && before !== undefined) fail("INVALID_CURSOR");
  await assertMember(userId, conversationId);
  const { messages, hasMore } = await repo.findMessages(conversationId, {
    after,
    before,
    limit,
  });
  // Forward reads continue from the newest; older pages from the oldest.
  const edge = after !== undefined ? messages.at(-1) : messages[0];
  return {
    messages: messages.map(toPublicMessage),
    nextCursor: edge ? edge.sequence : (after ?? null),
    hasMore,
  };
};

export const sendMessage = async (userId, conversationId, { clientMessageId, text }) => {
  const { conversation, role, recipientId } = await assertMember(userId, conversationId);
  const clean = typeof text === "string" ? text.trim() : "";
  const clientId = typeof clientMessageId === "string" ? clientMessageId.trim() : "";
  if (!clean) fail("MESSAGE_REQUIRED");
  if (clean.length > MAX_TEXT_LENGTH) fail("MESSAGE_TOO_LONG");
  if (!clientId || clientId.length > 100) fail("CLIENT_MESSAGE_ID_REQUIRED");

  const existing = await repo.findByClientId(conversationId, userId, clientId);
  if (existing) {
    return { message: toPublicMessage(existing), recipientId, duplicate: true };
  }
  if (conversation.blockedBy?.length) fail("CHAT_BLOCKED");
  const recent = await repo.countRecentBySender(userId, new Date(Date.now() - 60_000));
  if (recent >= MAX_MESSAGES_PER_MINUTE) fail("RATE_LIMITED");

  const sequence = await repo.nextSequence(conversationId, clean);
  try {
    const created = await repo.createMessage({
      conversationId,
      senderId: userId,
      senderRole: role,
      clientMessageId: clientId,
      sequence,
      text: clean,
      messageType: "TEXT",
    });
    return { message: toPublicMessage(created), recipientId, duplicate: false };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const saved = await repo.findByClientId(conversationId, userId, clientId);
    return { message: toPublicMessage(saved), recipientId, duplicate: true };
  }
};

export const markRead = async (userId, conversationId, throughSequence) => {
  const { conversation, role, recipientId } = await assertMember(userId, conversationId);
  const through = Math.min(throughSequence, conversation.lastSequence || 0);
  const updated = await repo.advanceReadSequence(conversationId, readField(role), through);
  const current = updated[readField(role)];

  const { filter } = await scopeFor(userId);
  const { items } = await repo.findConversations(filter);
  let totalUnreadCount = 0;
  for (const item of items) {
    const itemRole = roleOf(item, userId);
    totalUnreadCount += await repo.countUnread(item._id, item[readField(itemRole)] || 0, itemRole);
  }

  return {
    recipientId,
    result: {
      conversationId: String(conversationId),
      throughSequence: current,
      unreadCount: await repo.countUnread(conversationId, current, role),
      totalUnreadCount,
    },
  };
};

export const setBlocked = async (userId, conversationId, blocked) => {
  await assertMember(userId, conversationId);
  const updated = await repo.setBlocked(conversationId, userId, blocked);
  const blockedBy = (updated.blockedBy || []).map(String);
  return {
    conversationId: String(conversationId),
    isBlocked: blockedBy.includes(String(userId)),
    canSend: blockedBy.length === 0,
  };
};

export const reportMessage = async (userId, conversationId, { messageId, reason }) => {
  await assertMember(userId, conversationId);
  validId(messageId, "MESSAGE_NOT_FOUND");
  const message = await repo.findMessageInConversation(messageId, conversationId);
  if (!message) fail("MESSAGE_NOT_FOUND");
  const report = await repo.createReport({
    conversationId,
    messageId,
    reporterId: userId,
    reason,
  });
  return { reportId: String(report._id), status: "RECEIVED" };
};
