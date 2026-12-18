import Booking from "../model/bookingModel.js";
import Branch from "../model/branchModel.js";
import ChatReport from "../model/chatReportModel.js";
import Conversation from "../model/conversationModel.js";
import Message from "../model/messageModel.js";
import User from "../model/userModel.js";

export const findCustomerBooking = async (bookingId, customerId) =>
  Booking.findOne({ _id: bookingId, customerId, deletedAt: null })
    .populate("statusId", "name")
    .lean();

export const findBranch = async (branchId) =>
  Branch.findOne({ _id: branchId, deletedAt: null }).select("name ownerId").lean();

export const findBranchesOfOwner = async (ownerId) =>
  Branch.find({ ownerId, deletedAt: null }).select("name ownerId").lean();

export const findUserName = async (userId) => {
  const user = await User.findById(userId).select("name").lean();
  return user?.name || "Customer";
};

export const findSalonConversation = async (customerId, branchId) =>
  Conversation.findOne({ type: "SALON", customerId, branchId, deletedAt: null }).lean();

export const findConversation = async (conversationId) =>
  Conversation.findOne({ _id: conversationId, type: "SALON", deletedAt: null }).lean();

export const createConversation = async (data) => {
  const created = await Conversation.create({ ...data, type: "SALON" });
  return created.toObject();
};

export const findConversations = async (filter, { skip = 0, limit = 0 } = {}) => {
  const query = { ...filter, type: "SALON", deletedAt: null };
  const [items, total] = await Promise.all([
    Conversation.find(query).sort({ lastMessageAt: -1 }).skip(skip).limit(limit).lean(),
    Conversation.countDocuments(query),
  ]);
  return { items, total };
};

export const countUnread = async (conversationId, afterSequence, ownRole) =>
  Message.countDocuments({
    conversationId,
    sequence: { $gt: afterSequence },
    senderRole: { $ne: ownRole },
    deletedAt: null,
  });

export const findLastMessage = async (conversationId) =>
  Message.findOne({ conversationId, deletedAt: null })
    .sort({ sequence: -1 })
    .select("text createdAt")
    .lean();

// Oldest first. `after` reads forward; otherwise the newest page before `before`.
export const findMessages = async (conversationId, { after, before, limit }) => {
  const filter = { conversationId, deletedAt: null };
  if (after !== undefined) filter.sequence = { $gt: after };
  if (before !== undefined) filter.sequence = { $lt: before };
  const forward = after !== undefined;
  const rows = await Message.find(filter)
    .sort({ sequence: forward ? 1 : -1 })
    .limit(limit + 1)
    .lean();
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  return { messages: forward ? page : page.reverse(), hasMore };
};

export const findByClientId = async (conversationId, senderId, clientMessageId) =>
  Message.findOne({ conversationId, senderId, clientMessageId }).lean();

export const countRecentBySender = async (senderId, since) =>
  Message.countDocuments({
    senderId,
    clientMessageId: { $type: "string" },
    createdAt: { $gte: since },
  });

export const nextSequence = async (conversationId, text) => {
  const updated = await Conversation.findByIdAndUpdate(
    conversationId,
    { $inc: { lastSequence: 1 }, $set: { lastMessage: text, lastMessageAt: new Date() } },
    { returnDocument: "after" },
  ).lean();
  return updated.lastSequence;
};

export const createMessage = async (data) => (await Message.create(data)).toObject();

export const advanceReadSequence = async (conversationId, field, sequence) =>
  Conversation.findByIdAndUpdate(
    conversationId,
    { $max: { [field]: sequence } },
    { returnDocument: "after" },
  ).lean();

export const setBlocked = async (conversationId, userId, blocked) =>
  Conversation.findByIdAndUpdate(
    conversationId,
    blocked ? { $addToSet: { blockedBy: userId } } : { $pull: { blockedBy: userId } },
    { returnDocument: "after" },
  ).lean();

export const findMessageInConversation = async (messageId, conversationId) =>
  Message.findOne({ _id: messageId, conversationId, deletedAt: null }).lean();

export const createReport = async (data) => ChatReport.create(data);
