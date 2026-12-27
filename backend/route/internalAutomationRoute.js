import express from "express";
import { dispatch } from "../controller/automationController.js";
import { verifyAutomationCall } from "../middleware/verifyAutomationCall.js";

const router = express.Router();

// Only n8n calls this: service token and signed raw body. No user token.
router.post(
  "/dispatch",
  express.raw({ type: "application/json", limit: "10kb" }),
  verifyAutomationCall,
  dispatch,
);

export default router;
