import bcrypt from "bcrypt";
import * as userRepository from "../../repository/userRepository.js";
import { generateAuthTokens } from "../auth/tokenService.js";
import { logoutUser } from "../auth/logoutService.js";
import { ROLES } from "../../config/role.js";

/**
 * Super Admin login.
 * Uses the same User model, bcrypt check and JWT/refresh-token generation as
 * the normal login, but only issues tokens to accounts whose role stored in
 * the database includes ADMIN.
 */
export const loginAdmin = async (credentials, reqDetails = {}) => {
  const { identifier, email, phone, password } = credentials;
  const loginQuery = (identifier || email || phone || "").trim();

  if (!loginQuery) {
    throw new Error("IDENTIFIER_REQUIRED");
  }

  const user = await userRepository.findByEmailOrPhone(loginQuery);
  if (!user) {
    throw new Error("INVALID_CREDENTIALS");
  }

  const isPasswordValid = await bcrypt.compare(password, user.password);
  if (!isPasswordValid) {
    throw new Error("INVALID_CREDENTIALS");
  }

  // Role is read from the database record, never from the request.
  if (!Array.isArray(user.roles) || !user.roles.includes(ROLES.ADMIN)) {
    throw new Error("NOT_ADMIN");
  }

  const tokens = await generateAuthTokens(user, reqDetails);

  return {
    admin: {
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      roles: user.roles,
      profilePhoto: user.profilePhoto,
    },
    tokens,
  };
};

/**
 * Logout follows the existing token strategy: the refresh token is revoked in
 * the AuthToken collection so it can no longer be used. Access tokens are
 * stateless JWTs and stay valid until they expire (JWT_ACCESS_EXPIRY); the
 * admin frontend deletes its copy on logout.
 */
export const logoutAdmin = async (refreshToken) => {
  await logoutUser(refreshToken);
};
