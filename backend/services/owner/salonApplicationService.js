import * as applicationRepository from "../../repository/salonApplicationRepository.js";
import * as userRepository from "../../repository/userRepository.js";
import {
  BRANCH_APPROVAL_STATUS,
  EDITABLE_BRANCH_STATUSES,
  MAX_GALLERY_PHOTOS,
} from "../../config/salonApproval.js";
import { ApplicationError } from "../../utils/applicationError.js";
import {
  detectImageType,
  isMediaConfigured,
  uploadImage,
  destroyImage,
  readImage,
} from "../media/mediaStorage.js";
import { ROLES } from "../../config/role.js";

const { DRAFT, PENDING, APPROVED, REJECTED } = BRANCH_APPROVAL_STATUS;

export const MAX_OPEN_APPLICATIONS = 10;
const CNIC_PATTERN = /^\d{5}-\d{7}-\d$/;
const MAX_MIN_BREAK = 60;

const fail = (status, code, message, details) => {
  throw new ApplicationError(status, code, message, details);
};

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export const maskCnic = (cnic) =>
  typeof cnic === "string" && CNIC_PATTERN.test(cnic) ? `*****-*******-${cnic.slice(-1)}` : null;

const photoView = (photo, { includeUrl }) => ({
  assetId: photo._id,
  purpose: photo.purpose,
  isPrivate: Boolean(photo.isPrivate),
  uploadedAt: photo.uploadedAt,
  // Public photos only. A private photo is read through the protected route.
  ...(includeUrl && !photo.isPrivate && photo.url && { url: photo.url }),
});

export const storefrontOf = (branch) =>
  (branch.photos || []).find((p) => p.purpose === "STOREFRONT") || null;

// What is still missing before the application can be submitted.
export const missingFieldsOf = (branch, owner) => {
  const missing = [];
  const blank = (v) => typeof v !== "string" || !v.trim();
  if (blank(branch.name)) missing.push("name");
  if (blank(branch.address)) missing.push("address");
  if (blank(branch.area)) missing.push("area");
  if (blank(branch.city)) missing.push("city");
  const c = branch.location?.coordinates;
  if (!Array.isArray(c) || c.length !== 2) missing.push("location");
  if (!owner || !CNIC_PATTERN.test(owner.cnic || "")) missing.push("ownerCnic");
  if (!storefrontOf(branch)) missing.push("storefrontPhoto");
  return missing;
};

export const toApplicationView = (branch, owner, { detail = true } = {}) => {
  const editable = EDITABLE_BRANCH_STATUSES.includes(branch.approvalStatus);
  const missingFields = missingFieldsOf(branch, owner);
  const view = {
    _id: branch._id,
    branchId: branch._id,
    approvalStatus: branch.approvalStatus,
    revision: branch.revision ?? 1,
    name: branch.name ?? null,
    city: branch.city ?? null,
    area: branch.area ?? null,
    submittedAt: branch.submittedAt ?? null,
    reviewedAt: branch.reviewedAt ?? null,
    // Shown while the owner still has to correct something.
    rejectionReason:
      branch.approvalStatus === REJECTED ? branch.rejectionReason ?? null : null,
    canEdit: editable,
    canSubmit: editable && missingFields.length === 0,
    createdAt: branch.createdAt,
    updatedAt: branch.updatedAt,
  };
  if (!detail) return view;

  return {
    ...view,
    address: branch.address ?? null,
    businessPhone: branch.businessPhone ?? null,
    salonType: branch.salonType ?? null,
    description: branch.description ?? null,
    amenities: branch.amenities ?? [],
    location: branch.location?.coordinates?.length === 2 ? branch.location : null,
    openingHours: branch.openingHours ?? [],
    policy: branch.policy ?? null,
    ownerCnic: maskCnic(owner?.cnic),
    missingFields,
    photos: (branch.photos || []).map((p) => photoView(p, { includeUrl: true })),
  };
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const loadOwner = async (ownerId) => {
  const owner = await userRepository.findOwnerForApplication(ownerId);
  if (!owner || owner.deletedAt) {
    fail(403, "USER_NOT_FOUND", "User account disabled or not found");
  }
  if (!owner.roles?.includes(ROLES.SALON_OWNER)) {
    fail(403, "ACCESS_DENIED", "Only salon owners can apply for a salon");
  }
  return owner;
};

// The phone must have been verified (OTP) before a salon can be started or sent.
const requireVerifiedPhone = (owner) => {
  if (!owner.isVerified) {
    fail(403, "PHONE_NOT_VERIFIED", "Verify your phone number before applying for a salon");
  }
};

const loadOwnedApplication = async (ownerId, id) => {
  const branch = await applicationRepository.findOwned(id, ownerId);
  // Same answer for "missing" and "someone else's": IDs cannot be probed.
  if (!branch || !branch.approvalStatus) {
    fail(404, "APPLICATION_NOT_FOUND", "Salon application not found");
  }
  return branch;
};

const assertEditable = (branch) => {
  if (!EDITABLE_BRANCH_STATUSES.includes(branch.approvalStatus)) {
    const messages = {
      [PENDING]: "This application is under review and cannot be changed",
      [APPROVED]: "This salon is already approved and cannot be changed here",
    };
    fail(409, "APPLICATION_LOCKED", messages[branch.approvalStatus] || "This application cannot be changed");
  }
};

const assertRevision = (branch, revision) => {
  if (branch.revision !== revision) {
    fail(409, "STALE_REVISION", "The application changed since you loaded it. Reload and try again.", {
      currentRevision: branch.revision,
    });
  }
};

// A conditional write came back empty: say why, from the current stored state.
const explainFailedWrite = async (ownerId, id, revision) => {
  const current = await loadOwnedApplication(ownerId, id);
  assertEditable(current);
  assertRevision(current, revision);
  fail(409, "CONFLICT", "The application was changed at the same time. Reload and try again.");
};

const assertUsableBreakPolicy = (policy) => {
  const min = policy.minBreakDuration ?? 15;
  const perDay = policy.maxBreakMinutesPerDay ?? 60;
  if (min > MAX_MIN_BREAK || min > perDay) {
    fail(
      400,
      "INVALID_BREAK_POLICY",
      "Minimum break cannot be more than 60 minutes or more than the daily limit",
    );
  }
};

// Request fields -> database change. `location: null` removes the pin.
const toChange = (payload, current) => {
  const set = {};
  const unset = {};
  for (const key of ["name", "description", "address", "area", "city", "openingHours"]) {
    if (payload[key] !== undefined) set[key] = payload[key];
  }
  // Optional fields: null (or an empty phone) removes the value.
  if (payload.businessPhone !== undefined) {
    if (payload.businessPhone === null || payload.businessPhone === "") unset.businessPhone = "";
    else set.businessPhone = payload.businessPhone;
  }
  if (payload.salonType !== undefined) {
    if (payload.salonType === null) unset.salonType = "";
    else set.salonType = String(payload.salonType).toUpperCase();
  }
  if (payload.amenities !== undefined) set.amenities = payload.amenities;
  if (payload.location !== undefined) {
    if (payload.location === null) unset.location = "";
    else {
      set.location = { type: "Point", coordinates: payload.location.coordinates };
    }
  }
  if (payload.policy !== undefined) {
    const merged = { ...(current?.policy || {}), ...payload.policy };
    assertUsableBreakPolicy(merged);
    set.policy = merged;
  }
  return { set, unset };
};

// ---------------------------------------------------------------------------
// Owner operations
// ---------------------------------------------------------------------------

export const startApplication = async (ownerId, payload = {}) => {
  const owner = await loadOwner(ownerId);
  requireVerifiedPhone(owner);

  const { clientRequestKey, ...fields } = payload;

  // A retry after a lost response returns the application that was created.
  if (clientRequestKey) {
    const existing = await applicationRepository.findByRequestKey(ownerId, clientRequestKey);
    if (existing) return { application: toApplicationView(existing, owner), created: false };
  }

  if ((await applicationRepository.countOpenApplications(ownerId)) >= MAX_OPEN_APPLICATIONS) {
    fail(
      409,
      "TOO_MANY_APPLICATIONS",
      `You can have at most ${MAX_OPEN_APPLICATIONS} unfinished salon applications`,
    );
  }

  const { set } = toChange(fields, null);
  try {
    const created = await applicationRepository.createDraft({
      ownerId,
      ...set,
      ...(clientRequestKey && { createRequestKey: clientRequestKey }),
    });
    return { application: toApplicationView(created, owner), created: true };
  } catch (error) {
    if (error?.code === 11000 && clientRequestKey) {
      const existing = await applicationRepository.findByRequestKey(ownerId, clientRequestKey);
      if (existing) return { application: toApplicationView(existing, owner), created: false };
    }
    throw error;
  }
};

export const listApplications = async (ownerId) => {
  const owner = await loadOwner(ownerId);
  const branches = await applicationRepository.listOwned(ownerId);
  return {
    total: branches.length,
    applications: branches.map((b) => toApplicationView(b, owner, { detail: false })),
  };
};

export const getApplication = async (ownerId, id) => {
  const owner = await loadOwner(ownerId);
  return toApplicationView(await loadOwnedApplication(ownerId, id), owner);
};

export const updateApplication = async (ownerId, id, payload) => {
  const owner = await loadOwner(ownerId);
  const { revision, ...fields } = payload;

  const current = await loadOwnedApplication(ownerId, id);
  assertEditable(current);
  assertRevision(current, revision);

  const { set, unset } = toChange(fields, current);
  const updated = await applicationRepository.updateIfCurrent(id, ownerId, revision, { set, unset });
  if (!updated) await explainFailedWrite(ownerId, id, revision);

  return toApplicationView(updated, owner);
};

const PUBLIC_PURPOSES = ["COVER", "GALLERY"];

export const uploadPhoto = async (ownerId, id, { file, purpose, revision }) => {
  const owner = await loadOwner(ownerId);
  const normalizedPurpose = String(purpose).toUpperCase();

  const current = await loadOwnedApplication(ownerId, id);
  assertEditable(current);
  assertRevision(current, revision);

  if (!file?.buffer) fail(400, "PHOTO_REQUIRED", "Send the image in the field `photo`");
  const type = detectImageType(file.buffer);
  if (!type) {
    fail(415, "UNSUPPORTED_MEDIA_TYPE", "The file is not a valid JPG, PNG or WEBP image");
  }

  const photos = current.photos || [];
  if (
    normalizedPurpose === "GALLERY" &&
    photos.filter((p) => p.purpose === "GALLERY").length >= MAX_GALLERY_PHOTOS
  ) {
    fail(409, "GALLERY_FULL", `A gallery can hold at most ${MAX_GALLERY_PHOTOS} photos`);
  }
  if (!isMediaConfigured()) {
    fail(503, "MEDIA_NOT_CONFIGURED", "Photo storage is not configured. Try again later.");
  }

  const isPrivate = normalizedPurpose === "STOREFRONT";
  let stored;
  try {
    stored = await uploadImage(file.buffer, {
      applicationId: String(id),
      purpose: normalizedPurpose,
      isPrivate,
    });
  } catch (error) {
    console.error("[salon application] upload failed:", error?.message || error);
    fail(502, "UPLOAD_FAILED", "The photo could not be stored. Try again.");
  }

  const entry = {
    purpose: normalizedPurpose,
    publicId: stored.publicId,
    format: stored.format ?? type.format,
    bytes: stored.bytes ?? file.buffer.length,
    url: isPrivate ? null : stored.url,
    isPrivate,
    uploadedAt: new Date(),
  };

  // STOREFRONT and COVER hold one photo: the new one replaces the old one.
  const replaced = normalizedPurpose === "GALLERY"
    ? []
    : photos.filter((p) => p.purpose === normalizedPurpose);
  const next = [
    ...photos.filter((p) => !replaced.includes(p)),
    entry,
  ];

  const updated = await applicationRepository.updateIfCurrent(id, ownerId, revision, {
    set: { photos: next },
  });
  if (!updated) {
    // The new image was never saved: do not keep it.
    await destroyImage(entry);
    await explainFailedWrite(ownerId, id, revision);
  }

  // Only now that the reference is stored is the old image removed.
  for (const old of replaced) await destroyImage(old);

  const saved = updated.photos.at(-1);
  return {
    photo: photoView(saved, { includeUrl: true }),
    application: toApplicationView(updated, owner),
  };
};

export const removePhoto = async (ownerId, id, assetId, revision) => {
  const owner = await loadOwner(ownerId);
  const current = await loadOwnedApplication(ownerId, id);
  assertEditable(current);
  assertRevision(current, revision);

  const photo = (current.photos || []).find((p) => String(p._id) === String(assetId));
  if (!photo) fail(404, "PHOTO_NOT_FOUND", "Photo not found");

  const updated = await applicationRepository.updateIfCurrent(id, ownerId, revision, {
    set: { photos: current.photos.filter((p) => p !== photo) },
  });
  if (!updated) await explainFailedWrite(ownerId, id, revision);

  await destroyImage(photo);
  return toApplicationView(updated, owner);
};

export const submitApplication = async (ownerId, id, revision) => {
  const owner = await loadOwner(ownerId);
  requireVerifiedPhone(owner);

  const current = await loadOwnedApplication(ownerId, id);
  assertEditable(current);
  assertRevision(current, revision);

  const missing = missingFieldsOf(current, owner);
  if (missing.length) {
    fail(400, "MISSING_FIELDS", "The application is incomplete", { missingFields: missing });
  }
  assertUsableBreakPolicy(current.policy || {});

  const updated = await applicationRepository.submitIfCurrent(id, ownerId, revision, {});
  if (!updated) await explainFailedWrite(ownerId, id, revision);

  return toApplicationView(updated, owner);
};

// Reads a photo of the caller's own application (private storefront included).
export const readOwnPhoto = async (ownerId, id, assetId) => {
  const branch = await loadOwnedApplication(ownerId, id);
  return readPhotoOf(branch, assetId);
};

export const readPhotoOf = async (branch, assetId) => {
  const photo = (branch.photos || []).find((p) => String(p._id) === String(assetId));
  if (!photo) fail(404, "PHOTO_NOT_FOUND", "Photo not found");
  try {
    return await readImage(photo);
  } catch (error) {
    console.error("[salon application] photo read failed:", error?.message || error);
    fail(502, "PHOTO_UNAVAILABLE", "The photo could not be loaded. Try again.");
  }
};

// ---------------------------------------------------------------------------
// Legacy single-call route: POST /api/owner/salon
// ---------------------------------------------------------------------------

// Same validation and review path as the application routes. A storefront
// photo cannot travel in this JSON body, so the call needs the id of an
// application that already holds one; otherwise it fails clearly (never a
// false success, never an automatic publication).
export const registerSalonLegacy = async (ownerId, payload) => {
  const { applicationId, clientRequestKey, ...fields } = payload;
  const owner = await loadOwner(ownerId);
  requireVerifiedPhone(owner);

  if (!applicationId) {
    fail(
      400,
      "MISSING_FIELDS",
      "A storefront photo is required. Create an application, upload the photo, then send its applicationId.",
      { missingFields: ["storefrontPhoto"] },
    );
  }

  const current = await loadOwnedApplication(ownerId, applicationId);
  assertEditable(current);

  const { set, unset } = toChange(fields, current);
  const updated = await applicationRepository.updateIfCurrent(
    applicationId,
    ownerId,
    current.revision,
    { set, unset },
  );
  if (!updated) await explainFailedWrite(ownerId, applicationId, current.revision);

  const submitted = await submitApplication(ownerId, applicationId, updated.revision);
  const branch = await applicationRepository.findOwned(applicationId, ownerId);
  return { submitted, branch };
};
