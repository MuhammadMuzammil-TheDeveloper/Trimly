import Joi from "joi";
import {
  REJECTION_REASON_MAX_LENGTH,
  SALON_TYPES,
  SALON_PHOTO_PURPOSES,
  MAX_AMENITIES,
  ALL_BRANCH_APPROVAL_STATUSES,
} from "../../config/salonApproval.js";

const objectId = Joi.string().regex(/^[0-9a-fA-F]{24}$/);
const time = Joi.string().pattern(/^([01]?\d|2[0-3]):[0-5]\d$/);
const DAYS = ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];

const toMinutes = (value) => {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
};

// Same shape as before: one entry per weekday.
export const openingHoursRule = Joi.array()
  .items(
    Joi.object({
      dayOfWeek: Joi.string().valid(...DAYS).required(),
      openTime: time,
      closeTime: time,
      isClosed: Joi.boolean(),
    }),
  )
  .max(7)
  .custom((hours, helpers) => {
    const days = hours.map((h) => h.dayOfWeek);
    if (new Set(days).size !== days.length) {
      return helpers.message("Opening hours cannot list the same day twice");
    }
    for (const entry of hours) {
      if (entry.isClosed) continue;
      if (!entry.openTime || !entry.closeTime) {
        return helpers.message(`${entry.dayOfWeek} needs openTime and closeTime, or isClosed: true`);
      }
      if (toMinutes(entry.openTime) >= toMinutes(entry.closeTime)) {
        return helpers.message(`${entry.dayOfWeek}: closeTime must be later than openTime`);
      }
    }
    return hours;
  });

// [longitude, latitude]
const locationRule = Joi.object({
  type: Joi.string().valid("Point"),
  coordinates: Joi.array()
    .ordered(
      Joi.number().min(-180).max(180).required(),
      Joi.number().min(-90).max(90).required(),
    )
    .length(2)
    .required(),
});

const policyRule = Joi.object({
  allowBarberToggle: Joi.boolean(),
  maxBreakMinutesPerDay: Joi.number().min(15),
  minBreakDuration: Joi.number().min(15),
});

// Fields the owner may write. Owner, status, review data and CNIC are never
// accepted from a request.
const fields = {
  name: Joi.string().trim().min(3).max(100),
  businessPhone: Joi.string().trim().pattern(/^0\d{10}$/).allow("", null).messages({
    "string.pattern.base": "Business phone must be 11 digits, starting with 0",
  }),
  salonType: Joi.string().uppercase().valid(...SALON_TYPES).allow(null),
  description: Joi.string().trim().max(1000).allow(""),
  amenities: Joi.array().items(Joi.string().trim().min(1).max(40)).max(MAX_AMENITIES).unique(),
  address: Joi.string().trim().min(5).max(300),
  area: Joi.string().trim().min(2).max(100),
  city: Joi.string().trim().min(2).max(100),
  location: locationRule.allow(null),
  openingHours: openingHoursRule,
  policy: policyRule,
};

const revision = Joi.number().integer().min(1).required();
const clientRequestKey = Joi.string().trim().min(8).max(100).pattern(/^[\w.-]+$/);

export const idParamSchema = Joi.object({ id: objectId.required() });
export const photoParamSchema = Joi.object({ id: objectId.required(), assetId: objectId.required() });

export const startApplicationSchema = Joi.object({ ...fields, clientRequestKey });
export const updateApplicationSchema = Joi.object({ ...fields, revision })
  .min(2)
  .messages({ "object.min": "Send at least one field to change" });
export const submitApplicationSchema = Joi.object({ revision });
export const photoUploadFieldsSchema = Joi.object({
  purpose: Joi.string().uppercase().valid(...SALON_PHOTO_PURPOSES).required(),
  revision,
});
export const removePhotoSchema = Joi.object({ revision });

// Legacy one-shot route: the old fields plus the application that holds the photo.
export const legacyRegisterSalonSchema = Joi.object({
  name: fields.name.required(),
  address: fields.address.required(),
  area: fields.area.required(),
  city: fields.city,
  location: locationRule.required(),
  openingHours: fields.openingHours,
  policy: fields.policy,
  businessPhone: fields.businessPhone,
  salonType: fields.salonType,
  description: fields.description,
  amenities: fields.amenities,
  applicationId: objectId,
  clientRequestKey,
});

// Admin
export const adminListApplicationsQuerySchema = Joi.object({
  status: Joi.string()
    .uppercase()
    .valid(...ALL_BRANCH_APPROVAL_STATUSES.filter((s) => s !== "DRAFT"), "ALL")
    .default("PENDING"),
  search: Joi.string().trim().max(100).allow(""),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(50).default(20),
});
export const adminApproveSchema = Joi.object({ revision });
export const adminRejectSchema = Joi.object({
  revision,
  rejectionReason: Joi.string().trim().min(3).max(REJECTION_REASON_MAX_LENGTH).required(),
});
