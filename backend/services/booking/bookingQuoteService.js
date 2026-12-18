import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";

import { isBarberBranchPublic } from "../customer/publicBranchGate.js";
import { calculateDeposit } from "../../config/bookingRules.js";

const QUOTE_MINUTES = 5;

const fail = (code, message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
};

// Read-only price preview. It reserves nothing and does not check the slot.
export const getBookingQuote = async ({ barberProfileId, serviceIds, redeemPoints = 0 }) => {
  // No conversion rule has been agreed, so points cannot be spent yet.
  if (redeemPoints > 0) {
    fail("INSUFFICIENT_POINTS", "Redeeming points is not available yet", 409);
  }

  const barber = await barberProfileRepository.findBarberProfile(barberProfileId);
  if (!barber || !(await isBarberBranchPublic(barber))) {
    fail("BARBER_NOT_FOUND", "Barber not found", 404);
  }

  const services = await serviceRepository.findServicesByIds(
    serviceIds,
    barber.currentBranchId,
  );
  if (services.length !== serviceIds.length) {
    fail("INVALID_SERVICES", "One or more services are not available", 400);
  }

  // Same calculation as booking creation.
  const subtotal = services.reduce((sum, s) => sum + s.price, 0);

  return {
    subtotal,
    discountAmount: 0,
    pointsToRedeem: 0,
    totalAmount: subtotal,
    depositAmount: calculateDeposit(subtotal),
    currency: "PKR",
    quoteId: null,
    expiresAt: new Date(Date.now() + QUOTE_MINUTES * 60 * 1000),
  };
};
