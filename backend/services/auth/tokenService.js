import jwt from "jsonwebtoken";
import crypto from "crypto";
import * as authTokenRepository from "../../repository/authTokenRepository.js";
import * as userRepository from "../../repository/userRepository.js";

export const generateAuthTokens = async (user, reqDetails = {}) => {
  const accessToken = jwt.sign(
    {
      id: user._id,
      email: user.email,
      roles: user.roles,
    },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: process.env.JWT_ACCESS_EXPIRY },
  );

  const rawRefreshToken = crypto.randomBytes(40).toString("hex");
  const refreshTokenHash = crypto
    .createHash("sha256")
    .update(rawRefreshToken)
    .digest("hex");

  const expiryDays = Number(process.env.REFRESH_TOKEN_EXPIRY_DAYS);
  const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);

  await authTokenRepository.createAuthToken({
    userId: user._id,
    refreshTokenHash,
    ipAddress: reqDetails.ip || null,
    userAgent: reqDetails.userAgent || null,
    deviceFcmToken: reqDetails.deviceFcmToken || null,
    expiresAt,
  });

  return {
    accessToken,
    refreshToken: rawRefreshToken,
  };
};

export const refreshAccessToken = async (rawRefreshToken, reqDetails = {}) => {
  const refreshTokenHash = crypto
    .createHash("sha256")
    .update(rawRefreshToken)
    .digest("hex");

  const authToken = await authTokenRepository.findByHash(refreshTokenHash);

  if (!authToken || authToken.isRevoked || authToken.deletedAt) {
    throw new Error("INVALID_REFRESH_TOKEN");
  }

  if (authToken.expiresAt < new Date()) {
    throw new Error("INVALID_REFRESH_TOKEN");
  }

  const user = await userRepository.findById(authToken.userId);
  if (!user || user.deletedAt) {
    throw new Error("INVALID_REFRESH_TOKEN"); // ← Suspended user can't refresh
  }

  // Generate new access token only (keep same refresh token)
  const accessToken = jwt.sign(
    { id: user._id, email: user.email, roles: user.roles },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: process.env.JWT_ACCESS_EXPIRY },
  );

  return {
    accessToken,
    refreshToken: rawRefreshToken, // same refresh token
  };
};