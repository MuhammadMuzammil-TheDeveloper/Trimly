import User from "../model/userModel.js";

export const findById = async (userId) => {
  return await User.findById(userId);
};

export const findByIdWithPassword = async (userId) => {
  return await User.findOne({ _id: userId, deletedAt: null }).select(
    "+password",
  );
};

export const isDeletedUser = async (userId) => {
  return !!(await User.exists({ _id: userId, deletedAt: { $ne: null } }));
};

export const isActiveUser = async (userId) => {
  return !!(await User.exists({ _id: userId, deletedAt: null }));
};

export const findByIdSelect = async (userId, selectFields) => {
  return await User.findById(userId).select(selectFields);
};

export const findByEmail = async (email) => {
  return await User.findOne({ email, deletedAt: null });
};

export const findByPhone = async (phone) => {
  return await User.findOne({ phone, deletedAt: null });
};

export const findByEmailOrPhone = async (loginQuery) => {
  return await User.findOne({
    $or: [{ email: loginQuery.toLowerCase() }, { phone: loginQuery }],
    deletedAt: null,
  }).select("+password");
};

export const findByEmailNotDeleted = async (email) => {
  return await User.findOne({ email, deletedAt: null });
};

// Counts one guess of a live reset code. Returns null when there is no live code
// or its guesses are used up. One atomic update, so parallel guesses all count.
export const claimResetAttempt = async (email, maxAttempts) => {
  return await User.findOneAndUpdate(
    {
      email,
      deletedAt: null,
      resetToken: { $ne: null },
      resetTokenExpiry: { $gt: new Date() },
      resetAttempts: { $not: { $gte: maxAttempts } },
    },
    { $inc: { resetAttempts: 1 } },
    { returnDocument: "after" },
  );
};

// Sets the new password only while the code is still unused.
export const consumeResetToken = async (userId, resetToken, password) => {
  return await User.findOneAndUpdate(
    { _id: userId, resetToken },
    { password, resetToken: null, resetTokenExpiry: null, resetAttempts: 0 },
    { returnDocument: "after" },
  );
};

// Counts one guess of the code for a new email, like claimResetAttempt.
export const claimEmailChangeAttempt = async (userId, maxAttempts) => {
  return await User.findOneAndUpdate(
    {
      _id: userId,
      deletedAt: null,
      pendingEmailExpiry: { $gt: new Date() },
      pendingEmailAttempts: { $not: { $gte: maxAttempts } },
    },
    { $inc: { pendingEmailAttempts: 1 } },
    { returnDocument: "after" },
  ).select("+pendingEmail +pendingEmailCode");
};

// Moves the verified address into place while its code is still unused. A reset
// code sent to the old address dies with it.
export const applyEmailChange = async (userId, codeHash, email) => {
  return await User.findOneAndUpdate(
    { _id: userId, pendingEmailCode: codeHash },
    {
      $set: { email, emailChangedAt: new Date(), resetToken: null, resetTokenExpiry: null },
      $unset: { pendingEmail: 1, pendingEmailCode: 1, pendingEmailExpiry: 1, pendingEmailAttempts: 1 },
    },
    { returnDocument: "after" },
  );
};

// Adds one role and leaves the others (and the rest of the user) untouched.
export const addRole = async (userId, role) => {
  return await User.findByIdAndUpdate(
    userId,
    { $addToSet: { roles: role } },
    { returnDocument: "after" },
  );
};

export const createUser = async (userData) => {
  return await User.create(userData);
};

export const updateUserById = async (userId, updateData) => {
  return await User.findByIdAndUpdate(userId, updateData, { new: true });
};

export const findCustomerProfileById = async (userId) => {
  return await User.findOne({
    _id: userId,
    deletedAt: null,
  }).select(
    "name email phone profilePhoto roles isVerified favorites createdAt updatedAt",
  );
};

export const updateCustomerProfileById = async (userId, updateData) => {
  return await User.findOneAndUpdate(
    {
      _id: userId,
      deletedAt: null,
    },
    {
      $set: updateData,
    },
    {
      new: true,
      runValidators: true,
      context: "query",
    },
  ).select(
    "name email phone profilePhoto roles isVerified favorites createdAt updatedAt",
  );
};

export const findActiveUserById = async (userId) => {
  return await User.findOne({
    _id: userId,
    deletedAt: null,
  });
};

export const clearCustomerProfilePhoto = async (userId, publicId) => {
  return await User.findOneAndUpdate(
    {
      _id: userId,
      deletedAt: null,
      profilePhotoPublicId: publicId,
    },
    {
      $set: {
        profilePhoto: null,
        profilePhotoPublicId: null,
      },
    },
    {
      new: true,
      runValidators: true,
    },
  ).select("name email profilePhoto");
};

export const incrementLoyaltyPoints = async (userId, points) => {
  return await User.findByIdAndUpdate(
    userId,
    { $inc: { loyaltyPoints: points } },
    { returnDocument: "after" },
  );
};

// ==========================================
// Admin: Salon owner registration requests
// ==========================================

const SALON_REQUEST_OWNER_FIELDS =
  "name email phone cnic profilePhoto roles isVerified salonApproval createdAt updatedAt";

export const findSalonOwnerRequests = async (filter, { skip, limit }) => {
  return await User.find(filter)
    .select(SALON_REQUEST_OWNER_FIELDS)
    .sort({ createdAt: -1, _id: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countSalonOwnerRequests = async (filter) => {
  return await User.countDocuments(filter);
};

export const findSalonOwnerRequestById = async (filter) => {
  return await User.findOne(filter)
    .select(SALON_REQUEST_OWNER_FIELDS)
    .populate("salonApproval.reviewedBy", "name email")
    .lean();
};

// Atomic status transition. Only matches when the current status is the
// expected one, so concurrent approve/reject calls cannot both succeed.
export const transitionSalonApprovalStatus = async (
  filter,
  salonApprovalUpdate,
) => {
  const $set = {};
  for (const [key, value] of Object.entries(salonApprovalUpdate)) {
    $set[`salonApproval.${key}`] = value;
  }

  return await User.findOneAndUpdate(
    filter,
    { $set },
    { returnDocument: "after", runValidators: true },
  )
    .select(SALON_REQUEST_OWNER_FIELDS)
    .lean();
};

// ==========================================
// Salon applications: owner checks and legacy flag
// ==========================================

export const findOwnerForApplication = async (ownerId) =>
  User.findById(ownerId).select("name email phone cnic isVerified roles deletedAt").lean();

// Owners whose name, e-mail, phone or CNIC match the regex (admin search).
export const findOwnerIdsByText = async (regex) =>
  User.distinct("_id", {
    roles: "SALON_OWNER",
    deletedAt: null,
    $or: [{ name: regex }, { email: regex }, { phone: regex }, { cnic: regex }],
  });

// First approved salon: the owner-level flag follows, so the old guard and the
// dashboard agree. Does nothing when the owner is already APPROVED.
export const markOwnerApprovedByBranch = async (ownerId, reviewerId) =>
  User.updateOne(
    { _id: ownerId, "salonApproval.status": { $ne: "APPROVED" } },
    {
      $set: {
        "salonApproval.status": "APPROVED",
        "salonApproval.reviewedBy": reviewerId,
        "salonApproval.reviewedAt": new Date(),
        "salonApproval.rejectionReason": null,
      },
    },
  );
