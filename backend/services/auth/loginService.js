import bcrypt from "bcrypt";
import * as userRepository from "../../repository/userRepository.js";
import { generateAuthTokens } from "./tokenService.js";
import { ROLES } from "../../config/role.js";
import { resolveSalonApprovalStatus } from "../../config/salonApproval.js";
import { findOwnerApplicationStatuses } from "../../repository/salonApplicationRepository.js";

// PENDING | APPROVED | REJECTED as before, plus NOT_STARTED for a new owner
// without a submitted salon. A new owner's state follows their salons; an
// owner-level decision of the legacy queue is shown as it was stored.
const resolveOwnerOnboardingStatus = async (user) => {
  const flag = resolveSalonApprovalStatus(user);
  if (flag !== "NOT_STARTED") return flag;

  const statuses = await findOwnerApplicationStatuses(user._id);
  if (statuses.includes("APPROVED")) return "APPROVED";
  if (statuses.includes("PENDING")) return "PENDING";
  if (statuses.includes("REJECTED")) return "REJECTED";
  return "NOT_STARTED";
};

export const loginUser = async (credentials, reqDetails = {}) => {
  const { identifier, email, phone, password } = credentials;

  const loginQuery = identifier || email || phone;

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

  const tokens = await generateAuthTokens(user, reqDetails);

  return {
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      roles: user.roles,
      profilePhoto: user.profilePhoto,
      isVerified: user.isVerified,
      // Only present for salon owners: NOT_STARTED | PENDING | APPROVED | REJECTED
      ...(user.roles?.includes(ROLES.SALON_OWNER) && {
        salonApprovalStatus: await resolveOwnerOnboardingStatus(user),
      }),
    },
    tokens,
  };
};