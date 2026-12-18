import mongoose from "mongoose";
import {
  ALL_BRANCH_APPROVAL_STATUSES,
  BRANCH_APPROVAL_STATUS,
  SALON_TYPES,
  SALON_PHOTO_PURPOSES,
} from "../config/salonApproval.js";

// Everything except a DRAFT must be complete, exactly as before applications
// existed. Only a saved-but-unsubmitted application may miss fields.
const requiredUnlessDraft = function () {
  return this.approvalStatus !== BRANCH_APPROVAL_STATUS.DRAFT;
};

// A photo managed by the platform. `publicId` never leaves the server.
const photoSchema = new mongoose.Schema(
  {
    purpose: { type: String, enum: SALON_PHOTO_PURPOSES, required: true },
    // Cloudinary asset. STOREFRONT is stored as a private (authenticated)
    // asset; COVER and GALLERY are public and only shown for approved salons.
    publicId: { type: String, required: true },
    format: { type: String, default: null },
    bytes: { type: Number, default: 0 },
    url: { type: String, default: null }, // only set for public purposes
    isPrivate: { type: Boolean, default: false },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true },
);

const reviewEntrySchema = new mongoose.Schema(
  {
    revision: Number,
    decision: { type: String, enum: ["APPROVED", "REJECTED"] },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    reviewedAt: Date,
    reason: { type: String, default: null },
  },
  { _id: false },
);

const branchSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Branch owner reference is required"],
    },
    name: {
      type: String,
      required: [requiredUnlessDraft, "Branch name is required"],
      trim: true,
    },
    address: {
      type: String,
      required: [requiredUnlessDraft, "Address is required"],
      trim: true,
    },
    area: {
      type: String,
      required: [requiredUnlessDraft, "Area is required"],
      trim: true,
    },
    city: {
      type: String,
      required: [requiredUnlessDraft, "City is required"],
      default: "Karachi",
      trim: true,
    },
    openingHours: [
      {
        dayOfWeek: {
          type: String,
          enum: [
            "MONDAY",
            "TUESDAY",
            "WEDNESDAY",
            "THURSDAY",
            "FRIDAY",
            "SATURDAY",
            "SUNDAY",
          ],
        },
        openTime: { type: String }, // "10:00"
        closeTime: { type: String }, // "20:00"
        isClosed: { type: Boolean, default: false },
      },
    ],

    location: {
      type: {
        type: String,
        enum: ["Point"],
      },
      coordinates: {
        type: [Number],
        default: undefined,
        validate: {
          validator: function (value) {
            return (
              value === undefined ||
              (value.length === 2 &&
                value.every(Number.isFinite) &&
                value[0] >= -180 &&
                value[0] <= 180 &&
                value[1] >= -90 &&
                value[1] <= 90)
            );
          },
          message: "Coordinates must be [longitude, latitude]",
        },
      },
    },

    isOpen: {
      type: Boolean,
      default: true,
    },
    policy: {
      allowBarberToggle: { type: Boolean, default: false }, // Toggle disabled by default
      maxBreakMinutesPerDay: { type: Number, default: 60 }, // Owner set karega (e.g., 60)
      minBreakDuration: { type: Number, default: 15 },
    },
    avgRating: {
      type: Number,
      default: 0.0,
      min: [0, "Rating cannot be less than 0"],
      max: [5, "Rating cannot be more than 5"],
    },
    ratingCount: {
      type: Number,
      default: 0,
    },
    // One authoritative review state per location. There is no default on
    // purpose: a record without a status is legacy data and is never treated
    // as approved unless the rollout flag says so (config/branchVisibility.js).
    approvalStatus: {
      type: String,
      enum: ALL_BRANCH_APPROVAL_STATUSES,
    },
    // Optimistic-lock counter. Every owner change and every submission adds 1.
    revision: { type: Number, default: 0 },
    // Optional details of the application
    businessPhone: { type: String, default: undefined, trim: true },
    salonType: { type: String, enum: SALON_TYPES, default: undefined },
    description: { type: String, default: undefined, trim: true, maxlength: 1000 },
    amenities: { type: [String], default: undefined },
    photos: { type: [photoSchema], default: undefined },
    // Review data (owner and reviewing admin only, never public)
    submittedAt: { type: Date, default: null },
    submittedRevision: { type: Number, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    rejectionReason: { type: String, default: null, maxlength: 500 },
    reviewHistory: { type: [reviewEntrySchema], default: undefined },
    // Client-generated key so a retried create returns the same application.
    createRequestKey: { type: String, default: undefined },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// A draft has no pin; MongoDB's 2dsphere index rejects a location without
// coordinates, so the whole field is dropped instead of leaving an empty shell.
branchSchema.pre("validate", function () {
  const coordinates = this.location?.coordinates;
  if (Array.isArray(coordinates) && coordinates.length === 2) {
    this.location.type = "Point";
  } else {
    this.location = undefined;
  }
});

branchSchema.index({ ownerId: 1 });
branchSchema.index({ approvalStatus: 1, deletedAt: 1 });
branchSchema.index(
  { ownerId: 1, createRequestKey: 1 },
  {
    unique: true,
    partialFilterExpression: { createRequestKey: { $type: "string" } },
  },
);
branchSchema.index({ area: 1, city: 1 });
branchSchema.index({ location: "2dsphere" });

const Branch = mongoose.model("Branch", branchSchema);

export default Branch;