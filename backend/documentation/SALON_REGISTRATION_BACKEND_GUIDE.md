# Salon Registration & Verification – Backend Integration Guide

For the frontend team. Backend only; nothing here is deployed. Base path `/api`. All calls need `Authorization: Bearer <accessToken>`.

Envelope: success `{ "success": true, "message": "...", "data": {...} }`, error `{ "success": false, "error": { "code": "UPPER_SNAKE", "message": "...", "details": {...}? } }`.

## 1. Model in one minute

- One **salon application = one Branch** (`application id == branch _id`, it never changes).
- `approvalStatus`: `DRAFT` → `PENDING` → `APPROVED` or `REJECTED`; `REJECTED` → edit → `PENDING` again.
- `revision` is a version number. **Send the last `revision` you received** on every write. If it is old you get `409 STALE_REVISION` (reload and retry).
- Owner may have many applications at different stages. A second salon never affects an approved first one.
- Only `APPROVED` salons are visible/bookable for customers and usable in owner operational screens.
- The owner needs **no account-level approval** to start. The CNIC from signup is used; no extra documents. Phone OTP verifies the phone only (`isVerified` must be true to start/submit, else `403 PHONE_NOT_VERIFIED`).

## 2. Owner routes (role `SALON_OWNER`)

| Method | Path | Purpose |
|---|---|---|
| POST | `/owner/salon-applications` | Start a draft. Body may hold any fields below + `clientRequestKey` (8–100 chars `[\w.-]`, or header `Idempotency-Key`). 201 new, 200 if the key was already used by this owner. Max 10 unfinished applications (`409 TOO_MANY_APPLICATIONS`). |
| GET | `/owner/salon-applications` | `data: { total, applications[] }` (summary: `_id, approvalStatus, revision, name, city, area, submittedAt, reviewedAt, rejectionReason, canEdit, canSubmit`). |
| GET | `/owner/salon-applications/:id` | Full view (see §4). |
| PATCH | `/owner/salon-applications/:id` | Save/resume. Body: `revision` (required) + at least one field. Only DRAFT/REJECTED. |
| POST | `/owner/salon-applications/:id/photos` | multipart: `photo` (file), `purpose` = `STOREFRONT` \| `COVER` \| `GALLERY`, `revision`. JPG/PNG/WEBP, ≤ 5 MB, 1 file. |
| DELETE | `/owner/salon-applications/:id/photos/:assetId` | body `{ revision }`. |
| GET | `/owner/salon-applications/:id/photos/:assetId/content` | Streams the image (needed for the private storefront; send the auth header, e.g. fetch as blob). |
| POST | `/owner/salon-applications/:id/submit` | body `{ revision }` → `PENDING`. |
| GET | `/owner/salons` | Approved, operating salons only: `data: { total, salons: [{ _id, name, address, area, city, approvalStatus, isOpen, createdAt }] }`. Empty list = 200. |
| POST | `/owner/salon` | Kept for old clients (see §6). |

Editable fields (anything else, e.g. `ownerId`, `approvalStatus`, `cnic`, `reviewedBy`, is rejected with 400):
`name` (3–100), `address`, `area`, `city`, `location` (`{ "type":"Point", "coordinates":[lng, lat] }`, or `null` to clear), `openingHours` (`[{dayOfWeek, openTime, closeTime}]` or `{dayOfWeek, isClosed: true}`; `dayOfWeek` is `MONDAY`..`SUNDAY`, times `HH:mm`; no duplicate days, openTime < closeTime; the array you send replaces the old one), `policy`, `businessPhone` (string, 11 digits starting 0, e.g. `"03001234567"`; `null` or `""` clears it), `salonType` (`MEN|WOMEN|UNISEX`, `null` clears it), `description` (≤ 1000), `amenities` (≤ 20, unique strings).

Photo rules: `STOREFRONT` – exactly one, **private** (no URL is ever returned; read via `/content`), required to submit. `COVER` – one, public. `GALLERY` – up to 8, public. Uploading to `STOREFRONT`/`COVER` again replaces the old one (old file removed only after the new one is saved). Public photos are shown to customers only after approval. Real file content is checked, not the file name.

Submit requires: name, address, area, city (no default any more), map pin, CNIC on the owner account, one storefront photo. Missing items → `400 MISSING_FIELDS` with `error.details.missingFields` (e.g. `["location","storefrontPhoto"]`). `canSubmit` in the application view tells the UI in advance.

## 3. Admin routes (role `ADMIN`)

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/salon-applications?status=PENDING&search=&page=1&limit=20` | `status`: `PENDING` (default) `APPROVED` `REJECTED` `ALL`. Drafts never appear. `search` = salon name/city/area or owner name/phone. `data: { applications[], pagination{page,limit,total,totalPages,hasNextPage,hasPrevPage} }`. CNIC is masked here. |
| GET | `/admin/salon-applications/:id` | Review detail: salon fields, `coordinates{longitude,latitude}`, owner with **full CNIC**, `photos[].contentPath`, `reviewHistory`, `submittedRevision`. |
| GET | `/admin/salon-applications/:id/photos/:assetId/content` | Image stream (auth header required). |
| PATCH | `/admin/salon-applications/:id/approve` | body `{ revision }` (the revision from the detail you reviewed). |
| PATCH | `/admin/salon-applications/:id/reject` | body `{ revision, rejectionReason }` (3–500 chars, trimmed). |

An admin cannot decide on their own salon (`403 SELF_APPROVAL_FORBIDDEN`). Deciding an application that is not `PENDING` → `409 INVALID_STATE`; old revision → `409 STALE_REVISION`. The old owner-level admin routes (`/admin/salon-requests...`) still exist, but they only set the owner flag and can never publish a salon. Dashboard stats gained `notStarted` and `applications{draft,pending,approved,rejected}`.

## 4. Application view (owner GET)

```json
{
  "_id": "…", "branchId": "…", "approvalStatus": "REJECTED", "revision": 7,
  "name": "Glow Studio", "address": "…", "area": "Clifton", "city": "Karachi",
  "location": { "type": "Point", "coordinates": [67.03, 24.81] },
  "openingHours": [], "policy": {}, "businessPhone": "03001234567",
  "salonType": "UNISEX", "description": null, "amenities": [],
  "ownerCnic": "*****-*******-1",
  "submittedAt": "…", "reviewedAt": "…", "rejectionReason": "Storefront photo is unclear",
  "canEdit": true, "canSubmit": true, "missingFields": [],
  "photos": [{ "assetId": "…", "purpose": "STOREFRONT", "isPrivate": true, "uploadedAt": "…" },
             { "assetId": "…", "purpose": "COVER", "isPrivate": false, "url": "https://…" }]
}
```
`rejectionReason` is only set while status is `REJECTED`.

## 5. Error codes

`VALIDATION_ERROR` 400 · `MISSING_FIELDS` 400 (+`details.missingFields`) · `INVALID_BREAK_POLICY` 400 · `PHONE_NOT_VERIFIED` 403 · `ACCESS_DENIED`/`FORBIDDEN` 403 · `SELF_APPROVAL_FORBIDDEN` 403 · `BRANCH_NOT_APPROVED` 403 (operational owner route on an unapproved salon) · `APPLICATION_NOT_FOUND` / `PHOTO_NOT_FOUND` 404 (also for someone else's application) · `APPLICATION_LOCKED` 409 (under review / approved) · `STALE_REVISION` 409 (+`details.currentRevision`) · `INVALID_STATE` 409 · `CONFLICT` 409 · `TOO_MANY_APPLICATIONS` 409 · `GALLERY_FULL` 409 · `FILE_TOO_LARGE` 413 · `UNSUPPORTED_MEDIA_TYPE` 415 · `TOO_MANY_FILES`/`UPLOAD_FAILED`/`PHOTO_REQUIRED` 400/502 · `MEDIA_NOT_CONFIGURED` 503 · `PHOTO_UNAVAILABLE` 502 · `SERVER_ERROR` 500.

## 6. Compatibility changes to existing contracts

- `POST /owner/salon` used to crash. It now needs `applicationId` of a draft that already has a storefront photo (photo cannot travel in JSON). Without it: `400 MISSING_FIELDS` (`storefrontPhoto`). Success keeps `201` and `{ _id, name, address, area, city, approvalStatus, policy, message }` (+`revision`); status is `PENDING`, never auto-approved.
- `GET /owner/salons` now works and lists **approved** salons only (use `/owner/salon-applications` for the rest). It keeps `data.total` and `data.salons[]`.
- Owner router no longer demands an approved *owner*. Operational owner routes (barbers, services, schedules, statistics, discounts, reviews, off-peak…) check that the **specific salon** is the caller's and `APPROVED`; otherwise `403 BRANCH_NOT_APPROVED`. Unknown/foreign salons answer as before.
- Login `salonApprovalStatus` for owners can now be `NOT_STARTED` (no salon submitted yet). It becomes `PENDING`/`APPROVED`/`REJECTED` from the owner's salons.
- Customer side: salon list, search, area, nearby, detail, opening hours, services, categories, barbers, favorites, recommendations, availability, quotes, booking creation (incl. off-peak, queue, rebook) only work for `APPROVED` salons; others answer 404 as if absent. Existing bookings, payments, chat and receipts are untouched.
- Public salon detail adds `coverPhoto` and `gallery` (public URLs only).
- Branch no longer defaults to `PENDING`; seed scripts now set `APPROVED` for demo salons.

## 7. Walkthrough

1. Owner registers + phone OTP (existing). Login returns `salonApprovalStatus: "NOT_STARTED"`.
2. `POST /owner/salon-applications` `{ "clientRequestKey": "app-uuid-0001" }` → draft, `revision: 1`.
3. `PATCH …/:id` `{ "revision": 1, name, address, area, city, location }` → new `revision`.
4. `POST …/:id/photos` multipart (`STOREFRONT`, latest revision) → returns `application.revision`.
5. `POST …/:id/submit` `{ revision }` → `PENDING`. Screen is read-only (`canEdit:false`).
6. Admin: list `PENDING`, open detail, view photo via `contentPath`, then approve or reject with a reason.
7. Rejected: owner reads `rejectionReason`, fixes with PATCH/photos, submits again (same id). Approved: salon appears in `GET /owner/salons` and for customers.

## 8. Route map for UI

Owner UI: onboarding wizard = `salon-applications*`; salon switcher / dashboard = `GET /owner/salons`; status screen = application GET. Admin UI: queue/detail/decision = `admin/salon-applications*`. Customer app: no new routes; just don't expect unapproved salons (404).

## 9. Config (names only)

`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (without them photo upload answers 503, no public fallback), `BRANCH_APPROVAL_LEGACY_MODE` (optional; `allow-missing` temporarily treats salons with **no** stored status as approved during rollout; stored PENDING/REJECTED/DRAFT are never treated as approved; default strict).

## 10. Legacy data rollout

Existing branches saved before this change have no `approvalStatus` and become invisible in strict mode. Plan:
1. Back up the database.
2. Run the inventory (read-only): `node scripts/reconcileSalonApproval.js` (from `backend/`). It prints counts per state and, per legacy salon, active-appointment count and owner-level hint (ids only, no personal data).
3. The team reviews and writes an allowlist of salon ids. Optionally set `BRANCH_APPROVAL_LEGACY_MODE=allow-missing` while deciding.
4. Apply: `node scripts/reconcileSalonApproval.js --apply --allowlist salons.json --backup backup.json` (approves only allowlisted legacy salons, writes backup first, idempotent).
5. Rollback: `node scripts/reconcileSalonApproval.js --rollback backup.json --apply` (dry run without `--apply`).

The utility was **not run** against any database. Also deploy the new `salonApproval` owner field before relying on it (previously it was silently dropped).

## 11. Changed / new files (all under `backend/`)

New: `config/branchVisibility.js`, `middleware/requireOperatingBranch.js`, `middleware/uploadSalonPhoto.js`, `utils/applicationError.js`, `services/media/mediaStorage.js`, `services/customer/publicBranchGate.js`, `services/owner/salonApplicationService.js`, `services/admin/salonApplicationReviewService.js`, `controller/salonApplicationController.js`, `repository/salonApplicationRepository.js`, `validation/owner/salonApplicationValidation.js`, `scripts/reconcileSalonApproval.js`, `tests/helpers/approvedBranch.js`, `tests/unit/salonRegistration.test.js`, `tests/unit/salonApprovalLegacy.test.js`, this guide.
Modified: branch/user models, `config/salonApproval.js`, owner/admin routes and controllers, branch/favorite/recommendation/service/user repositories, customer + booking services (approval gates), owner/statistics/discount/schedule services, login service, admin salon-request service, seed scripts, and existing test fixtures (branches now created `APPROVED`).

## 12. Tests

From `backend/`: `npm test -- --runInBand`. Baseline before changes: 16 suites / 170 tests passed. After: 18 suites / 191 tests passed (21 new). External storage is mocked; all data synthetic.

## 13. Not tested / limits

- Real Cloudinary upload/signed read (mocked driver only); real phone OTP; no load/concurrency beyond the two-request race test.
- Existing routes not in the list above that take a branch only inside a nested resource are covered by the per-salon guard only where the id resolves (branchId, barberProfileId, serviceId, requestId, suggestionId, bookingId); review other owner routes if added later.
- Staff-side (barber) screens for a salon that becomes unapproved were not changed.

## 14. Suggested commit groups

1. Models + config + repositories (approval fields, `salonApproval` persistence).
2. Application service/controllers/routes/validation/media + admin review.
3. Customer/booking visibility gates + owner per-salon guard + login/dashboard.
4. Seeds, reconciliation script, test fixtures and new tests, docs.

## 15. Unresolved dependencies

Cloudinary credentials in the target environment; team decision on legacy salon allowlist; frontend must send `revision` on every write and fetch private images with the auth header.
