import { randomUUID } from "node:crypto";

// Stand-in for the payment provider. The real JazzCash / Easypaisa sandbox is
// planned for FYP-2; when it arrives only this file changes: charge the card
// or wallet here and return the provider's transaction id and raw response.
export const DEFAULT_PAYMENT_METHOD = "JAZZCASH";

export const chargeDeposit = async ({ booking, method }) => ({
  gateway: method || DEFAULT_PAYMENT_METHOD,
  transactionId: `MOCK-${randomUUID()}`,
  amount: booking.depositAmount,
  rawGatewayResponse: { mock: true },
});
