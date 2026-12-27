import { dispatchEvent } from "../services/automation/automationEventService.js";
import { dispatchSchema } from "../validation/automation/dispatchValidation.js";

// POST /api/internal/m7/dispatch  body: { version: 1, eventId }
export const dispatch = async (req, res) => {
  const { error, value } = dispatchSchema.validate(req.automationBody, {
    abortEarly: false,
    stripUnknown: false,
  });
  if (error) {
    return res.status(400).json({
      success: false,
      error: { code: "VALIDATION_ERROR", message: error.details.map((d) => d.message).join("; ") },
    });
  }

  try {
    const data = await dispatchEvent(value);
    return res.status(200).json({ success: true, message: "Event processed", data });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    if (statusCode >= 500) console.error("M7 dispatch error:", err.message);
    return res.status(statusCode).json({
      success: false,
      error: { code: err.code || "INTERNAL_ERROR", message: statusCode >= 500 ? "Could not process the event" : err.message },
    });
  }
};
