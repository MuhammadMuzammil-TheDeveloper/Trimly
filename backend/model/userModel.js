import mongoose from "mongoose";
import { ALL_ROLES, ROLES } from "../config/role.js";
import {
  ALL_SALON_APPROVAL_STATUSES,
  REJECTION_REASON_MAX_LENGTH,
} from "../config/salonApproval.js";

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
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^\w+([\.-]?\w+)*@\w+([\.-]?\w+)*(\.\w{2,3})+$/,
        "Please enter a valid email address",
      ],
    },
    phone: {
      type: String,
      required: [true, "Phone number is required"],
      unique: true,
      trim: true,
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
    loyaltyPoints: {
      type: Number,
      default: 0,
      min: [0, "Loyalty points cannot be negative"],
    },
    // Salon owner registration request reviewed by the Super Admin.
    // Not set for customers/barbers. Salon owners created before this
    // workflow existed have no status and are treated as APPROVED.
    salonApproval: {
      status: {
        type: String,
        enum: ALL_SALON_APPROVAL_STATUSES,
      },
      submittedAt: {
        type: Date,
      },
      reviewedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
      reviewedAt: {
        type: Date,
      },
      rejectionReason: {
        type: String,
        trim: true,
        maxlength: [
          REJECTION_REASON_MAX_LENGTH,
          `Rejection reason cannot exceed ${REJECTION_REASON_MAX_LENGTH} characters`,
        ],
      },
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

userSchema.index({ roles: 1, "salonApproval.status": 1, createdAt: -1 });

const User = mongoose.model("User", userSchema);

export default User;
