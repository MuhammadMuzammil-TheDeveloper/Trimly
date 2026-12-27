import SentimentAlert from "../model/sentimentAlertModel.js";
import BranchSentimentState from "../model/branchSentimentStateModel.js";

// Reserves the cooldown of a salon for this exact set of reviews. Returns true
// for exactly one caller: the cooldown must be over and the set must be new.
export const reserveCooldown = async (branchId, signature, now, cooldownUntil) => {
  try {
    await BranchSentimentState.create({ branchId });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  const reserved = await BranchSentimentState.findOneAndUpdate(
    { branchId, cooldownUntil: { $lte: now }, lastSignature: { $ne: signature } },
    { $set: { cooldownUntil, lastSignature: signature } },
    { returnDocument: "after" },
  ).lean();
  return Boolean(reserved);
};

export const createAlert = async (data) => (await SentimentAlert.create(data)).toObject();

export const setAlertDelivery = async (alertId, fields) =>
  SentimentAlert.updateOne({ _id: alertId }, { $set: fields });

export const findAlertsWithFailedEmail = async (maxAttempts, limit = 10) =>
  SentimentAlert.find({ emailStatus: "FAILED", emailAttempts: { $lt: maxAttempts } })
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean();

export const bumpEmailAttempt = async (alertId, status) =>
  SentimentAlert.updateOne({ _id: alertId }, { $set: { emailStatus: status }, $inc: { emailAttempts: 1 } });
