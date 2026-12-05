
import User from "../model/userModel.js";

export const registerPushToken = async (
  userId,
  token,
  platform
) => {
  // Update platform if this token is already registered.
  const existing = await User.updateOne(
    {
      _id: userId,
      "pushTokens.token": token,
    },
    {
      $set: {
        "pushTokens.$.platform": platform,
      },
    }
  );

  if (existing.matchedCount > 0) {
    return;
  }

  // Register a new token.
  await User.updateOne(
    { _id: userId },
    {
      $push: {
        pushTokens: {
          token,
          platform,
          createdAt: new Date(),
        },
      },
    }
  );
};

export const removePushToken = async (userId, token) => {
  return User.updateOne(
    { _id: userId },
    {
      $pull: {
        pushTokens: { token },
      },
    }
  );
};
