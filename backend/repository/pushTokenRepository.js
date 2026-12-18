
import User from "../model/userModel.js";

export const registerPushToken = async (
  userId,
  token,
  platform
) => {
  // A token belongs to one device, so one user. If another account was last
  // signed in on this phone, take the token away from it.
  await User.updateMany(
    { _id: { $ne: userId }, "pushTokens.token": token },
    { $pull: { pushTokens: { token } } }
  );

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

// For a token Expo reports as dead: nobody should keep it.
export const removePushTokenEverywhere = async (token) => {
  return User.updateMany(
    { "pushTokens.token": token },
    { $pull: { pushTokens: { token } } }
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
