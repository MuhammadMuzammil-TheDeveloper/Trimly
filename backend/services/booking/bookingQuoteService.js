import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";

import { isBarberBranchPublic } from "../customer/publicBranchGate.js";
import { calculateDeposit } from "../../config/bookingRules.js";
import { priceServicesForSlot } from "./servicePricingService.js";
import {
  createRedemptionQuote,
  selectionKeyOf,
} from "../customer/loyaltyService.js";

const QUOTE_MINUTES = 5;

const fail = (code, message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  throw error;
};

// Read-only price preview. It reserves nothing and does not check the slot.
// With `redeemPoints` it also returns a five minute quote for spending them;
// the customer is always the signed-in one.
export const getBookingQuote = async (
  customerId,
  { barberProfileId, serviceIds, date, startTime, redeemPoints = 0 },
) => {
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

  // Same calculation as booking creation: service discounts first (they need
  // the date and start time), then loyalty points on the discounted subtotal.
  const pricing = await priceServicesForSlot({
    branchId: barber.currentBranchId,
    services,
    date,
    startTime,
  });
  const subtotal = pricing.subtotal;
  const details = (quote) => ({
    originalSubtotal: pricing.originalSubtotal,
    serviceDiscountAmount: pricing.serviceDiscountAmount,
    ...quote,
    remainingAmount: Math.round((quote.totalAmount - quote.depositAmount) * 100) / 100,
    services: pricing.lines,
  });

  if (redeemPoints > 0) {
    if (!date || !startTime) {
      fail("QUOTE_TIME_REQUIRED", "Date and start time are required to spend points", 400);
    }
    if (new Date(`${date}T${startTime}:00.000+05:00`) <= new Date()) {
      fail("START_TIME_PASSED", "This time has already passed", 400);
    }
    return details(
      await createRedemptionQuote(customerId, {
        selection: selectionKeyOf({ barberProfileId, services: pricing.lines, date, startTime }),
        subtotal,
        points: redeemPoints,
      }),
    );
  }

  return details({
    subtotal,
    discountAmount: 0,
    pointsToRedeem: 0,
    totalAmount: subtotal,
    depositAmount: calculateDeposit(subtotal),
    currency: "PKR",
    quoteId: null,
    expiresAt: new Date(Date.now() + QUOTE_MINUTES * 60 * 1000),
  });
};
