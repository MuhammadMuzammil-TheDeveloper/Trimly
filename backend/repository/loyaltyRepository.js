import LoyaltyEntry from "../model/loyaltyEntryModel.js";
import User from "../model/userModel.js";

export const findEntryByKey = async (key) => LoyaltyEntry.findOne({ key }).lean();

export const createEntry = async (data) => LoyaltyEntry.create(data);

export const countEarnEntries = async (customerId) =>
  LoyaltyEntry.countDocuments({ customerId, type: "EARN" });

export const countEntries = async (customerId) =>
  LoyaltyEntry.countDocuments({ customerId });

// Oldest first, so a running balance can be calculated.
export const findAllEntries = async (customerId) =>
  LoyaltyEntry.find({ customerId }).sort({ createdAt: 1, _id: 1 }).lean();

export const getCachedBalance = async (customerId) => {
  const user = await User.findById(customerId).select("loyaltyPoints").lean();
  return user?.loyaltyPoints || 0;
};

export const setCachedBalance = async (customerId, balance) =>
  User.findByIdAndUpdate(customerId, { $set: { loyaltyPoints: Math.max(0, balance) } });
