import { M7, automationSettings } from "../config/automation.js";
import { isSameSecret, isValidSignature } from "../services/automation/automationSigner.js";

const reject = (res, status, code, message) =>
  res.status(status).json({ success: false, error: { code, message } });

// For routes n8n calls. Needs the raw body (express.raw before this) and
// both: the service token and a fresh HMAC signature of the raw body.
export const verifyAutomationCall = (req, res, next) => {
  const { serviceToken, callbackSecret } = automationSettings();
  if (!serviceToken || !callbackSecret) {
    return reject(res, 503, "AUTOMATION_NOT_CONFIGURED", "Automation is not configured");
  }

  const bearer = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!isSameSecret(serviceToken, bearer)) {
    return reject(res, 401, "INVALID_SERVICE_TOKEN", "Invalid service token");
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  const valid = isValidSignature(
    callbackSecret,
    req.headers["x-trimly-timestamp"],
    rawBody,
    String(req.headers["x-trimly-signature"] || ""),
    M7.SIGNATURE_TOLERANCE_MS,
  );
  if (!valid) return reject(res, 401, "INVALID_SIGNATURE", "Invalid or expired signature");

  try {
    req.automationBody = JSON.parse(rawBody);
  } catch {
    return reject(res, 400, "INVALID_JSON", "Body is not valid JSON");
  }
  return next();
};
