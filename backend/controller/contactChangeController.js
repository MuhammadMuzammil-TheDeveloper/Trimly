import * as contactChangeService from "../services/auth/contactChangeService.js";

// 400 (not 401) for a wrong password or token, so the app's token-refresh
// interceptor is not triggered.
const ERRORS = {
  USER_NOT_FOUND: [404, "User not found"],
  INVALID_CURRENT_PASSWORD: [400, "Current password is incorrect"],
  SAME_EMAIL: [400, "This is already your email address"],
  SAME_PHONE: [400, "This is already your phone number"],
  EMAIL_EXISTS: [409, "Email is already registered"],
  PHONE_EXISTS: [409, "Phone number is already registered"],
  CHANGE_TOO_SOON: [409, "You changed this recently"],
  INVALID_OR_EXPIRED_CODE: [400, "Invalid or expired code. Request a new one."],
  PHONE_NOT_VERIFIED: [400, "This phone number was not verified"],
  EMAIL_NOT_SENT: [502, "The code could not be emailed. Try again."],
};

const FIREBASE_TOKEN_ERRORS = [
  "auth/argument-error",
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/invalid-id-token",
];

const reply = (res, status, code, message, details) =>
  res.status(status).json({ success: false, error: { code, message, ...(details && { details }) } });

const handle = (service, message) => async (req, res) => {
  try {
    const data = await service(req.user.id, req.body);
    return res.status(200).json({ success: true, message, data });
  } catch (error) {
    if (ERRORS[error.message]) {
      const [status, text] = ERRORS[error.message];
      const next = error.details?.nextAllowedAt;
      const date = next && next.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Asia/Karachi" });
      return reply(res, status, error.message, date ? `${text}. You can change it again on ${date}.` : text, error.details);
    }
    if (FIREBASE_TOKEN_ERRORS.includes(error.code)) {
      return reply(res, 400, "PHONE_NOT_VERIFIED", "The phone verification expired. Request a new code.");
    }
    if (error.code === 11000) {
      const code = error.keyPattern?.phone ? "PHONE_EXISTS" : "EMAIL_EXISTS";
      return reply(res, 409, code, ERRORS[code][1]);
    }
    console.error("Contact change error:", error.message);
    return reply(res, 500, "SERVER_ERROR", "Internal server error");
  }
};

export const RequestEmailChange = handle(contactChangeService.requestEmailChange, "Code sent to the new email");
export const VerifyEmailChange = handle(contactChangeService.verifyEmailChange, "Email updated");
export const CheckPhoneChange = handle(contactChangeService.checkPhoneChange, "Phone number can be changed");
export const VerifyPhoneChange = handle(contactChangeService.verifyPhoneChange, "Phone number updated");
