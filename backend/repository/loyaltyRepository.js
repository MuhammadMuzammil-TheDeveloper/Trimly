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

// Spending: the balance only goes down if it is still high enough, in one
// step, so two requests cannot spend the same points.
export const debitCachedBalance = async (customerId, points) =>
  User.findOneAndUpdate(
    { _id: customerId, loyaltyPoints: { $gte: points } },
    { $inc: { loyaltyPoints: -points } },
    { returnDocument: "after" },
  ).lean();

export const creditCachedBalance = async (customerId, points) =>
  User.updateOne({ _id: customerId }, { $inc: { loyaltyPoints: points } });

// EARN rows with points since a date, oldest first (for the M7 reconcile job).
export const findEarnEntriesSince = async (since, limit = 200) =>
  LoyaltyEntry.find({
    type: "EARN",
    points: { $gt: 0 },
    bookingId: { $ne: null },
    createdAt: { $gte: since },
  })
    .sort({ createdAt: 1 })
    .limit(limit)
    .select("bookingId key")
    .lean();
