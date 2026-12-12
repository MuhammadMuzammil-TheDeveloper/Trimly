import mongoose from "mongoose";

const branchSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Branch owner reference is required"],
    },
    name: {
      type: String,
      required: [true, "Branch name is required"],
      trim: true,
    },
    address: {
      type: String,
      required: [true, "Address is required"],
      trim: true,
    },
    area: {
      type: String,
      required: [true, "Area is required"],
      trim: true,
    },
    city: {
      type: String,
      required: [true, "City is required"],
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
        default: "Point",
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
        approvalStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING", 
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

branchSchema.index({ ownerId: 1 });
branchSchema.index({ area: 1, city: 1 });
branchSchema.index({ location: "2dsphere" });

const Branch = mongoose.model("Branch", branchSchema);

export default Branch;