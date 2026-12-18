import mongoose from "mongoose";

const chatReportSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },
    messageId: { type: mongoose.Schema.Types.ObjectId, ref: "Message", required: true },
    reporterId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    reason: { type: String, required: true, trim: true },
  },
  { timestamps: true },
);

export default mongoose.model("ChatReport", chatReportSchema);
