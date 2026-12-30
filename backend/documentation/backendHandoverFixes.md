# Remaining Backend Issues: What Was Wrong, What We Fixed, What the App Must Do

Date: 19 Dec 2026. Source: the frontend team's lists (P4-28, P4-37, P4-38, P4-39, P4-26, P4-34/35).
Tests: `backend/tests/unit/backendHandoverFixes.test.js`, `serviceDiscounts.test.js`, plus additions in `slotSuggestions`, `noShowRisk`, `substituteBarber` and `rescheduleBooking` tests. Full suite: 28 suites, 398 tests, all passing.

Error format everywhere: `{ "success": false, "error": { "code": "UPPER_SNAKE", "message": "..." } }`.

---

## 1. P4-28: Owner schedule and leave routes rejected `branchId` (done)

**Problem.** `POST /api/owner/barbers/:barberProfileId/schedule`, `PUT .../schedule` and `PATCH .../unavailability` read `branchId` from the body, but their validators did not list it, so every request that sent it failed with `"branchId" is not allowed`. Requests without it failed in the service. Owners could not set schedules or mark a barber unavailable.

**Fix.** `branchId` is now a required 24-character ID in all three validators. The services already checked that the owner owns the salon and the barber works there (`UNAUTHORIZED` 403), and an unapproved salon now answers `403 BRANCH_NOT_APPROVED` (it was 500).

```http
POST /api/owner/barbers/{barberProfileId}/schedule
{ "branchId": "<branchId>", "schedule": [ { "dayOfWeek": "MONDAY", "startTime": "09:00", "endTime": "18:00", "isWorkingDay": true } ] }
```
`PUT` (edit) has the same body. `PATCH .../unavailability` body: `{ "branchId", "isUnavailable": true, "unavailableFrom": "2026-12-22", "unavailableTo": "2026-12-24", "reason": "Sick" }`.

**App.** Always send `branchId` in the body of these three calls. Missing or malformed: `400 VALIDATION_ERROR` ("Branch ID is required" / "Invalid Branch ID format").

## 2. P4-28: Schedule validation (done)

**Problem.** Owner set, owner edit and the barber's change request only checked the time format. A day could be listed twice, or end before it started.

**Fix.** Refused with `400 VALIDATION_ERROR`:
- the same weekday twice ("MONDAY is listed more than once"),
- a working day whose end is not after its start ("MONDAY: end time must be after start time"). Times are compared as times, so `9:00` and `10:00` work.

A day off can carry any times. Break times are not checked (the weekly break is on hold).

## 3. P4-28: Leave validation (done)

**Problem.** A barber's temporary leave only checked start before end (as text). Past dates, impossible dates (`2027-02-31`) and overlapping leaves were accepted, as were unavailability ranges starting in the past.

**Fix.**

| Call | New refusal |
| --- | --- |
| `POST /api/barber/leaves` | `400 INVALID_LEAVE_DATE` (not a real date), `400 LEAVE_IN_PAST`, `409 LEAVE_OVERLAP` (another leave of the same day overlaps the time; touching leaves are fine), `400 INVALID_TIME_RANGE` (times compared as times) |
| `PATCH /api/owner/barbers/:id/unavailability` | `400 INVALID_DATE` (not a real date), `400 UNAVAILABILITY_IN_PAST` (cannot start before today), `400 INVALID_DATE_RANGE` (existing) |

Today is allowed. There is no maximum length for an unavailability.

**App.** Show the server message. Date pickers should not offer past dates.

## 4. P4-28: Barber history leaked between salons (done)

**Problem.** `GET /api/owner/barbers/:barberProfileId/bookings?branchId=` returned every booking of the barber, including those made at an earlier salon, to the owner of the new salon (names, phones).

**Fix.** The list, its `total`, `page`, `totalPages` and the `status` filter only cover bookings of the owner's own salon (`branchId`).

**App.** Nothing to change. Old salon bookings will no longer appear.

## 5. P4-38: No-show risk in the barber timeline (done)

**Problem.** `GET /api/barber/dashboard/timeline` only had `riskScore` and `riskLevel`, and when risk could not be calculated it said `0` / `LOW`, which looks like a trusted customer.

**Fix.** Timeline, today's appointments and upcoming bookings all return the same three fields. If risk is unknown all three are `null`. A calculated 0 stays 0. A new customer has `riskFactors.finishedBookings: 0` (and score 10), so a new customer can be told apart from a reliable one.

```json
{ "riskScore": 52, "riskLevel": "HIGH",
  "riskFactors": { "finishedBookings": 8, "noShows": 4, "lateCancels": 1, "recentNoShows": 1, "loyaltyDiscount": 0 } }
```
**App.** Connect `RiskBadge` to the timeline. For `riskLevel: null` show no badge.

## 6. P4-37: Suggested slots echo the services (done)

`GET /api/customer/barbers/:barberId/suggested-slots?date=...&serviceIds=id1,id2` now returns `serviceIds: ["id1","id2"]` next to `serviceId` (null if `serviceIds` was used), `barberId`, `date`.

**App.** Compare `serviceIds` with the current selection and drop stale responses.

## 7. P4-26 and P4-34/35: Off-peak reschedule, owner notification (done)

Details are in `bookingDocumentation.md` section 8A.6:
- Barber request details (`GET /api/barber/booking-requests/:bookingId`) has `isOffPeakBooking`.
- `TOO_LATE_TO_RESCHEDULE` (400) now has `error.details: { "cutoffMinutes": 65, "isOffPeakBooking": true }`; regular bookings keep 60 minutes and the old message.
- `SUBSTITUTE_NEEDED` has `data.branchId`, and its push payload has `branchId`.
- Unapproved salon on substitute routes: `403 BRANCH_NOT_APPROVED`.

---

## 8. P4-39: Date and time specific discounts (done)

### 8.1 What was wrong
1. Accepting a suggestion set `discountPercentage` on services, but quotes and bookings charged the list price (quote, normal and off-peak booking, queue promotion).
2. The discount stayed on the service for every day until removed.
3. Accept and Ignore at the same moment could leave an ignored suggestion with an active discount, and refreshing the suggestions could overwrite a decision.

### 8.2 Rules (approved by the frontend team)
- A discount belongs to one **Karachi date** and a **time window**. The start is included, the end is not (`14:00` to `16:00` covers a booking starting at 14:00 and 15:59, not 16:00). Whole day is `00:00` to `24:00`.
- The booking's **start time** decides the discount.
- Percent is 1 to 70. Applies to chosen services or to all services of the salon.
- **Highest wins:** if several discounts match one service and slot, the highest percent applies. They are never added up.
- **Loyalty on top:** points are calculated on the discounted subtotal (100 points = Rs 50, at most 30% of the discounted subtotal, blocks of 100). Deposit (30%) is on the final total.
- Each service is rounded to whole rupees (`price * (1 - percent/100)`).
- Old bookings keep the prices saved in them. Cancelling or ending a discount never changes an existing booking.

### 8.3 Pricing examples
| Case | Calculation |
| --- | --- |
| 20% off a Rs 1,000 haircut | service discount 200, subtotal 800, deposit 240, remaining 560 |
| + 200 points (Rs 100) | total 700, deposit 210, remaining 490 |
| Haircut 1,000 (20%) + Beard 500 (no discount) | original 1,500, discount 200, subtotal 1,300 |
| Manual 20% and suggestion 35% on the same slot | 35% (highest) |
| Points cap on a Rs 800 subtotal | discount at most Rs 240, so 400 points (Rs 200) at most |

### 8.4 Owner endpoints (all need `branchId`; owner of an approved salon only)
**Create a manual discount**
```http
POST /api/owner/discounts
{ "branchId": "<branchId>", "serviceIds": ["<serviceId>"], "date": "2026-12-22",
  "startTime": "14:00", "endTime": "18:00", "discountPercentage": 20 }
```
`serviceIds` left out or empty means every active service. `startTime`/`endTime` left out means the whole day. Response 201:
```json
{ "success": true, "message": "Discount created", "data": {
  "discountId": "<id>", "branchId": "<branchId>", "source": "MANUAL", "suggestionId": null,
  "appliesToAllServices": false, "services": [ { "serviceId": "<serviceId>", "name": "Haircut" } ],
  "date": "2026-12-22", "startTime": "14:00", "endTime": "18:00", "discountPercentage": 20,
  "status": "UPCOMING", "createdAt": "2026-12-19T09:00:00.000Z", "cancelledAt": null } }
```
**List (manual and from suggestions together)**
`GET /api/owner/discounts?branchId=<id>&status=ACTIVE&source=MANUAL&page=1&limit=20`. `status` is `UPCOMING`, `ACTIVE`, `EXPIRED` or `CANCELLED` (worked out from the Karachi time now); `source` is `MANUAL` or `SUGGESTION`. Response `data`: `{ branchId, total, page, limit, totalPages, discounts: [ same item as above ] }`, newest date first.
**Cancel** `PATCH /api/owner/discounts/:discountId/cancel` with `{ "branchId" }`. Returns the discount with `status: "CANCELLED"`.

**Accept a suggestion** (existing endpoint, new optional window)
```http
PATCH /api/owner/discount-suggestions/:suggestionId/accept
{ "branchId": "<branchId>", "serviceIds": ["<id>"], "discountPercentage": 15, "startTime": "14:00", "endTime": "18:00" }
```
It now creates a discount for the suggestion's date (source `SUGGESTION`). The response is the suggestion with `status: "ACCEPTED"`, `discountId`, `startTime`, `endTime` and `appliedServices` (`previousDiscountPercent` is the best discount that service already had at the start of the window).

### 8.5 Errors
| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | wrong field, percent outside 1 to 70, bad time format |
| 400 | `DISCOUNT_INVALID_DATE` | not a real date |
| 400 | `DISCOUNT_IN_PAST` | date before today, or a window that has already ended today |
| 400 | `INVALID_TIME_WINDOW` | end not after start |
| 400 | `INVALID_SERVICE` | a service is not an active service of this salon |
| 403 | `UNAUTHORIZED`, `BRANCH_NOT_APPROVED` | not the owner, salon not approved |
| 404 | `DISCOUNT_NOT_FOUND`, `SUGGESTION_NOT_FOUND`, `BRANCH_NOT_FOUND` | |
| 409 | `DISCOUNT_ALREADY_CANCELLED`, `DISCOUNT_EXPIRED` | cancel an already cancelled or ended discount |
| 409 | `SUGGESTION_ALREADY_DECIDED` | Accept and Ignore at the same time (or a repeat): the loser changes nothing |
| 409 | `PRICE_CHANGED` | customer booking, see 8.6 |

### 8.6 Customer pricing contract
**Quote** `POST /api/bookings/quote` works with `redeemPoints: 0` (or left out) and with points. Send `date` and `startTime` to get service discounts; without them the list price is returned.
```json
{ "originalSubtotal": 2000, "serviceDiscountAmount": 400, "subtotal": 1600, "discountAmount": 100,
  "pointsToRedeem": 200, "totalAmount": 1500, "depositAmount": 450, "remainingAmount": 1050,
  "currency": "PKR", "quoteId": "<id or null>", "expiresAt": "...",
  "services": [ { "serviceId": "<id>", "name": "Haircut", "originalPrice": 1000, "discountPercentage": 20, "price": 800, "durationMinutes": 30 } ] }
```
`subtotal` is after service discounts; `discountAmount` is the loyalty discount (as before).

The same price fields (`originalSubtotal`, `serviceDiscountAmount`, `subtotal`, `discountAmount`, `totalAmount`, `depositAmount`, `remainingAmount`) come back from `POST /api/bookings` and `/off-peak`. Booking reads (`services[].price` is the price paid for that service; `originalPrice` and `discountPercentage` are new) have `originalSubtotal`, `serviceDiscountAmount`, `subtotal`, `discountAmount`, `pointsRedeemed`. Old bookings show `originalSubtotal = subtotal` and `serviceDiscountAmount: 0`.

**A discount ended or was cancelled between the quote and the booking.** Send the total the customer saw as `expectedTotalAmount` in `POST /api/bookings` (and `/off-peak`). If the real total is different, nothing is created and the answer is
```json
{ "success": false, "message": "The price changed. Check the price again.",
  "error": { "code": "PRICE_CHANGED", "message": "...", "details": { "currentTotalAmount": 1000, "currentDepositAmount": 300 } } }
```
The app shows the new price, gets a new quote and asks the customer again. With a loyalty quote (`quoteId`) the same `PRICE_CHANGED` comes with `details.currentSubtotal` even without `expectedTotalAmount`. `expectedTotalAmount` is optional, so apps that do not send it keep working (they are charged the current price).

**Queue promotion.** A queued request has no price. When the slot is promoted the booking is priced with the discounts valid for that date and time at that moment; the customer sees the amount in the booking and must pay the deposit within the usual 5 minutes (not paying cancels it). Points cannot be used when joining a queue.

**Rescheduling.** The price is not changed when a barber reschedules: the booking keeps the snapshot it was made with, even if the new time has a different discount.

### 8.7 The old `discountPercentage` field
- Kept in responses (owner service list, create and update, recommendations) as **the discount active right now** (highest matching dated discount at the current Karachi time). It cannot tell the price of a future appointment: use the quote.
- Writing it (service create or update) is ignored. Therefore the old way of "removing" a discount cannot cancel a scheduled discount; use `PATCH /api/owner/discounts/:id/cancel`.
- The stored value on a service is no longer used anywhere.

### 8.8 Migration
No automatic migration (a permanent discount has no date to convert to). Existing permanent discounts stop affecting prices after this deploy. To see which services had one:
`db.services.find({ discountPercentage: { $gt: 0 } })`. Owners create dated discounts for what they still want. New collection `servicediscounts` (created on first use), index `{ branchId, date, status }`. No environment changes. Rollback: ignore the collection; the new booking fields are optional.

### 8.9 Decisions are atomic
Accept first claims the suggestion with one conditional update (`PENDING` to `ACCEPTED`), then creates the discount. If creating the discount fails, the claim is undone (suggestion back to `PENDING`) so the owner can try again. Ignore uses the same conditional update, so only one of the two wins. Refreshing the list only changes still-pending suggestions. No database transaction (replica set) is needed.

### 8.10 Limits
- `GET /api/owner/discount-suggestions` still creates and refreshes suggestions (a read that writes). Documented, kept.
- There is no maximum number of discounts and no overlap check (highest wins).
- The discount list is filtered and paged in memory per salon.
- Tests: `serviceDiscounts.test.js` (17 tests). Full suite: 28 suites, 398 tests.

## Push delivery receipts (26 Dec 2026)

Expo answers a push in two steps: a **ticket** at once ("accepted") and a **receipt** later (the real result). A wrong Firebase (FCM V1) key, a removed device or a rate limit appears only in the receipt. `expoPushService.js` now keeps the ticket ids and, after `PUSH_RECEIPT_DELAY_MS` (default 120000 = 2 minutes, 0 turns it off), reads the receipts and logs every failure as `Expo push receipt error: <code> - <message>` (for example `InvalidCredentials`). A `DeviceNotRegistered` receipt removes that token. Ticket errors now log their message too, and a user with no device token logs `Push skipped: user <id> has no device token`. The check never throws and never changes the notification. The timer lives in memory, so a restart inside the 2 minutes skips that check. Tests: `tests/unit/pushReceipts.test.js`.
