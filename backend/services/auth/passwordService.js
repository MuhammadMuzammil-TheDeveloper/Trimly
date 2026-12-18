import crypto from "crypto";
import bcrypt from "bcrypt";
import { sendResetPasswordLink } from "../../utils/emailMailTrap.js";
import * as userRepository from "../../repository/userRepository.js";
import * as authTokenRepository from "../../repository/authTokenRepository.js";

const hashResetToken = (token) =>
  crypto.createHash("sha256").update(String(token)).digest("hex");

export const requestPasswordReset = async (email) => {
  const user = await userRepository.findByEmailNotDeleted(email);

  if (!user) {
    return { success: true };
  }

  const resetToken = crypto.randomBytes(32).toString("hex");
  const expiryMinutes = Number(process.env.RESET_TOKEN_EXPIRY_MINUTES) || 15;
  const resetTokenExpiry = new Date(Date.now() + expiryMinutes * 60 * 1000);

  // Only the hash is stored; the raw token travels in the email link.
  await userRepository.updateUserById(user._id, {
    resetToken: hashResetToken(resetToken),
    resetTokenExpiry,
  });

  const emailResult = await sendResetPasswordLink(user.email, resetToken);
  if (!emailResult?.success) {
    console.error("Password reset email was not sent:", emailResult?.error);
  }

  return { success: true }; 
};

export const verifyResetTokenService = async (token) => {
  const user = await userRepository.findByResetToken(hashResetToken(token));

  if (!user) {
    return { valid: false, message: "Invalid or expired reset token" };
  }

  if (!user.resetTokenExpiry || new Date(user.resetTokenExpiry) < new Date()) {
    return { valid: false, message: "Reset token has expired" };
  }

  return { valid: true };
};

export const resetPasswordWithToken = async (token, newPassword) => {
  const user = await userRepository.findByResetToken(hashResetToken(token));

  if (
    !user ||
    !user.resetTokenExpiry ||
    new Date(user.resetTokenExpiry) < new Date()
  ) {
    throw new Error("INVALID_OR_EXPIRED_TOKEN");
  }

  const hashedPassword = await bcrypt.hash(newPassword, 10);

  await userRepository.updateUserById(user._id, {
    password: hashedPassword,
    resetToken: null,
    resetTokenExpiry: null,
  });

  // A reset means the old password may be compromised: end all sessions.
  await authTokenRepository.revokeAllByUserId(user._id);

  return { success: true };
};

export const updateUserPassword = async (
  userId,
  currentPassword,
  newPassword,
) => {
  const user = await userRepository.findByIdWithPassword(userId);

  if (!user) {
    throw new Error("USER_NOT_FOUND");
  }

  const currentOk = await bcrypt.compare(currentPassword, user.password);
  if (!currentOk) {
    throw new Error("INVALID_CURRENT_PASSWORD");
  }

  if (currentPassword === newPassword) {
    throw new Error("SAME_PASSWORD");
  }

  const hashedPassword = await bcrypt.hash(newPassword, 10);

  await userRepository.updateUserById(userId, {
    password: hashedPassword,
  });

  // Force re-login everywhere with the new password.
  await authTokenRepository.revokeAllByUserId(userId);

  return { success: true };
};