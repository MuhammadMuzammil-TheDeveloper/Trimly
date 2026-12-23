import mongoose from "mongoose";
import LoyaltyQuote from "../model/loyaltyQuoteModel.js";

export const createQuote = async (data) => LoyaltyQuote.create(data);

export const findQuote = async (quoteId, customerId) => {
  if (!mongoose.isValidObjectId(quoteId)) return null;
  return LoyaltyQuote.findOne({ _id: quoteId, customerId }).lean();
};

// Only one request can win: the quote must still be unused and unexpired.
export const consumeQuote = async (quoteId, customerId, now = new Date()) =>
  LoyaltyQuote.findOneAndUpdate(
    { _id: quoteId, customerId, consumedAt: null, expiresAt: { $gt: now } },
    { $set: { consumedAt: now } },
    { returnDocument: "after" },
  ).lean();

export const attachBooking = async (quoteId, bookingId) =>
  LoyaltyQuote.updateOne({ _id: quoteId }, { $set: { bookingId } });

// The booking was not created, so the quote can be used again.
export const releaseQuote = async (quoteId) =>
  LoyaltyQuote.updateOne(
    { _id: quoteId },
    { $set: { consumedAt: null, bookingId: null } },
  );
