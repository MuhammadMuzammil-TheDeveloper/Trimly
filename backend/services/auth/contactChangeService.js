// Changing the email or phone of a signed-in account. The new value replaces the
// old one only after it is verified, and each can change once every 15 days.
import crypto from "crypto";
import bcrypt from "bcrypt";
import adminAuth from "../../config/firebase.js";
import * as userRepository from "../../repository/userRepository.js";
import { sendEmailChangeCode, sendContactChangedNotice } from "../../utils/emailMailTrap.js";
import { normalizePhoneForDB } from "../../utils/phoneFormatter.js";

export const CHANGE_COOLDOWN_DAYS = 15;
export const EMAIL_CODE_EXPIRY_MINUTES = 15;
export const MAX_EMAIL_CODE_ATTEMPTS = 5;

const hashCode = (code) => crypto.createHash("sha256").update(String(code)).digest("hex");

const fail = (code, details) => {
  const error = new Error(code);
  error.details = details;
  return error;
};

const assertCooldownOver = (changedAt) => {
  if (!changedAt) return;
  const nextAllowedAt = new Date(new Date(changedAt).getTime() + CHANGE_COOLDOWN_DAYS * 24 * 60 * 60 * 1000);
  if (nextAllowedAt > new Date()) throw fail("CHANGE_TOO_SOON", { nextAllowedAt });
};

const userAfterPasswordCheck = async (userId, currentPassword) => {
  const user = await userRepository.findByIdWithPassword(userId);
  if (!user) throw fail("USER_NOT_FOUND");
  if (!(await bcrypt.compare(currentPassword, user.password))) throw fail("INVALID_CURRENT_PASSWORD");
  return user;
};

// A failed notice must not undo a change that already happened.
const notify = async (email, what) => {
  const result = await sendContactChangedNotice(email, what);
  if (!result?.success) console.error("Contact change notice was not sent:", result?.error);
};

export const requestEmailChange = async (userId, { newEmail, currentPassword }) => {
  const user = await userAfterPasswordCheck(userId, currentPassword);
  assertCooldownOver(user.emailChangedAt);

  const email = newEmail.trim().toLowerCase();
  if (email === user.email) throw fail("SAME_EMAIL");
  if (await userRepository.findByEmail(email)) throw fail("EMAIL_EXISTS");

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  await userRepository.updateUserById(userId, {
    pendingEmail: email,
    pendingEmailCode: hashCode(code),
    pendingEmailExpiry: new Date(Date.now() + EMAIL_CODE_EXPIRY_MINUTES * 60 * 1000),
    pendingEmailAttempts: 0,
  });

  const sent = await sendEmailChangeCode(email, code, EMAIL_CODE_EXPIRY_MINUTES);
  if (!sent?.success) throw fail("EMAIL_NOT_SENT");
  return { email, expiresInMinutes: EMAIL_CODE_EXPIRY_MINUTES };
};

export const verifyEmailChange = async (userId, { code }) => {
  const user = await userRepository.claimEmailChangeAttempt(userId, MAX_EMAIL_CODE_ATTEMPTS);
  const codeHash = hashCode(code);
  if (!user || user.pendingEmailCode !== codeHash) throw fail("INVALID_OR_EXPIRED_CODE");
  assertCooldownOver(user.emailChangedAt);
  // Someone may have registered with this address since the code was sent.
  if (await userRepository.findByEmail(user.pendingEmail)) throw fail("EMAIL_EXISTS");

  const oldEmail = user.email;
  const updated = await userRepository.applyEmailChange(userId, codeHash, user.pendingEmail);
  if (!updated) throw fail("INVALID_OR_EXPIRED_CODE");

  await notify(oldEmail, "email address");
  return { email: updated.email };
};

const assertPhoneFree = async (user, newPhone) => {
  if (newPhone === user.phone) throw fail("SAME_PHONE");
  if (await userRepository.findByPhone(newPhone)) throw fail("PHONE_EXISTS");
};

// Run before the app asks Firebase for an OTP, so no SMS is spent on a change
// that would be refused anyway.
export const checkPhoneChange = async (userId, { newPhone, currentPassword }) => {
  const user = await userAfterPasswordCheck(userId, currentPassword);
  assertCooldownOver(user.phoneChangedAt);
  await assertPhoneFree(user, newPhone);
  return { phone: newPhone };
};

export const verifyPhoneChange = async (userId, { newPhone, currentPassword, idToken }) => {
  const user = await userAfterPasswordCheck(userId, currentPassword);
  assertCooldownOver(user.phoneChangedAt);
  await assertPhoneFree(user, newPhone);

  const decoded = await adminAuth.verifyIdToken(idToken);
  if (!decoded.phone_number || normalizePhoneForDB(decoded.phone_number) !== newPhone) {
    throw fail("PHONE_NOT_VERIFIED");
  }

  await userRepository.updateUserById(userId, {
    phone: newPhone,
    phoneChangedAt: new Date(),
    isVerified: true,
  });

  await notify(user.email, "phone number");
  return { phone: newPhone };
};
