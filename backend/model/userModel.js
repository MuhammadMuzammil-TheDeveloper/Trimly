import mongoose from "mongoose";
import { ALL_ROLES, ROLES } from "../config/role.js";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      match: [
        /^[a-zA-Z\s'-]+$/,
        "Name can only contain alphabets, spaces, hyphens, and apostrophes",
      ],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      lowercase: true,
      trim: true,
      match: [
        /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,})+$/,
        "Please enter a valid email address",
      ],
    },
    phone: {
      type: String,
      required: [true, "Phone number is required"],
      trim: true,
      match: [/^[0-9]{11}$/, "Phone number must be exactly 11 digits"],
    },
    cnic: {
      type: String,
      required: function () {
        return this.roles.includes(ROLES.SALON_OWNER);
      },
      validate: {
        validator: function (v) {
          if (!v && !this.roles.includes(ROLES.SALON_OWNER)) return true;
          return /^\d{5}-\d{7}-\d$/.test(v);
        },
        message: "Invalid CNIC format",
      },
    },
    password: {
      type: String,
      required: [true, "Password is required"],
      select: false,
    },
    profilePhoto: {
      type: String,
      default: null,
    },
    profilePhotoPublicId: {
      type: String,
      default: null,
    },
    roles: {
      type: [String],
      enum: ALL_ROLES,
      default: [ROLES.CUSTOMER],
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    resetToken: {
      type: String,
      default: null,
    },
    resetTokenExpiry: {
      type: Date,
      default: null,
    },
    // Wrong or right guesses of the current reset code; a new code resets it.
    resetAttempts: {
      type: Number,
      default: 0,
    },
    // When the email / phone last changed: each can change once every 15 days.
    emailChangedAt: { type: Date, default: null },
    phoneChangedAt: { type: Date, default: null },
    // A new email waiting for its code. It replaces `email` only once verified.
    pendingEmail: { type: String, lowercase: true, trim: true, select: false },
    pendingEmailCode: { type: String, select: false },
    pendingEmailExpiry: { type: Date, select: false },
    pendingEmailAttempts: { type: Number, select: false },
    favorites: {
      branches: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Branch",
        },
      ],
      barbers: [
        {
          type: mongoose.Schema.Types.ObjectId,
          ref: "User",
        },
      ],
    },
    // Owner-level flag of the legacy review. Never publishes a salon: every
    // location is approved on its own (see Branch.approvalStatus).
    salonApproval: {
      status: {
        type: String,
        enum: ["NOT_STARTED", "PENDING", "APPROVED", "REJECTED"],
      },
      submittedAt: { type: Date, default: null },
      reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      reviewedAt: { type: Date, default: null },
      rejectionReason: { type: String, default: null, maxlength: 500 },
    },
    // Expo push tokens, one per device. The field was lost in a merge on
    // 2026-12-14, which silently stopped tokens being saved (Mongoose drops
    // unknown fields) and so stopped all push notifications.
    pushTokens: [
      {
        token: {
          type: String,
          required: true,
        },
        platform: {
          type: String,
          enum: ["android", "ios"],
          required: true,
        },
        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    loyaltyPoints: {
      type: Number,
      default: 0,
      min: [0, "Loyalty points cannot be negative"],
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// Ordinary profile queries must not expose a device address. The Expo sender
// explicitly selects this field when it needs to notify a user.
userSchema.path("pushTokens").select(false);

userSchema.index({ phone: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });

const User = mongoose.model("User", userSchema);

export default User;
