import AuthToken from "../model/authTokenModel.js";

export const createAuthToken = async (tokenData) => {
  return await AuthToken.create(tokenData);
};

export const revokeAuthToken = async (refreshTokenHash, userId = null) => {
  return await AuthToken.updateOne(
    {
      refreshTokenHash,
      ...(userId ? { userId } : {}),
      isRevoked: false,
      deletedAt: null,
    },
    {
      $set: { isRevoked: true },
    },
  );
};

export const findByHash = async (hash) => {
  return await AuthToken.findOne({
    refreshTokenHash: hash,
    deletedAt: null,
  });
};

export const revokeAllByUserId = async (userId) => {
  return await AuthToken.updateMany(
    { userId, isRevoked: false, deletedAt: null },
    { $set: { isRevoked: true } },
  );
};
