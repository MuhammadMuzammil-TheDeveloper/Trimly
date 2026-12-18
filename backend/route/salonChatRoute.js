import express from "express";
import * as controller from "../controller/salonChatController.js";
import { requiredRoles } from "../middleware/Access.js";
import { validateBody, validateQuery } from "../middleware/validateBody.js";
import { ROLES } from "../config/role.js";
import * as schema from "../validation/chat/salonChatValidation.js";

// Mounted at /api/chat/conversations (authentication applied by chatRoute).
const router = express.Router();

const customerOnly = requiredRoles(ROLES.CUSTOMER);
router.use(requiredRoles(ROLES.CUSTOMER, ROLES.SALON_OWNER));

router.post("/", customerOnly, validateBody(schema.openConversationSchema), controller.openConversation);
router.get("/", validateQuery(schema.listConversationsQuerySchema), controller.listConversations);
router.get("/:conversationId/messages", validateQuery(schema.messagesQuerySchema), controller.getMessages);
router.post("/:conversationId/messages", validateBody(schema.sendMessageSchema), controller.sendMessage);
router.patch("/:conversationId/read", validateBody(schema.readSchema), controller.markRead);
router.patch("/:conversationId/block", validateBody(schema.blockSchema), controller.blockConversation);
router.post("/:conversationId/report", validateBody(schema.reportSchema), controller.reportConversation);

export default router;
