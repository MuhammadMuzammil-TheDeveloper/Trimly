import * as branchRepository from "../../repository/branchRepository.js";
import * as userRepository from "../../repository/userRepository.js";

// Customers can only reach APPROVED, non-deleted salons. An unapproved salon
// looks exactly like one that does not exist, so its existence is not leaked.
export const assertBranchIsPublic = async (
  branchId,
  { message = "Salon not found", code = "SALON_NOT_FOUND" } = {},
) => {
  if (await branchRepository.isBranchApprovedById(branchId)) return;

  const error = new Error(message);
  error.statusCode = 404;
  error.code = code;
  throw error;
};

// True when the barber works at an approved salon. A barber without a salon
// cannot be booked anyway, so that counts as not public too.
export const isBarberBranchPublic = async (barber) => {
  const branchId = barber?.currentBranchId?._id ?? barber?.currentBranchId;
  if (!branchId) return false;
  // A barber whose account was deleted takes no more bookings.
  const userId = barber.userId?._id ?? barber.userId;
  if (await userRepository.isDeletedUser(userId)) return false;
  return branchRepository.isBranchApprovedById(branchId);
};
