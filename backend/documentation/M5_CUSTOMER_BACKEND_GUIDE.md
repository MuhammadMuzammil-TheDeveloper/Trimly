# Trimly: recent backend work (frontend integration and testing guide)

**Branch:** `feature/m5-customer-apis`. The customer APIs described here are **not committed or pushed yet**.
**Checked against:** the working code on 17 December 2026. `npm test`: 140 of 140 pass. Sample responses were captured from the real routes against an in-memory MongoDB.

**Not covered:** barber reschedule and customer reschedule.

## Contents

1. [What was built and frontend status](#1-what-was-built-and-frontend-status)
2. [Common rules](#2-common-rules)
3. [API reference](#3-api-reference)
4. [Frontend integration guide](#4-frontend-integration-guide)
5. [Frontend testing guide](#5-frontend-testing-guide)
6. [Postman testing](#6-postman-testing)
7. [Dependencies, logic and known gaps](#7-dependencies-logic-and-known-gaps)

---

## 1. What was built and frontend status

| Feature | What it does | Frontend status |
| --- | --- | --- |
| Loyalty points | Points on visit completion, fifth-visit bonus, balance and history | **Built** (`Profile/Rewards.js`) |
| Reviews | Submit, edit within 24 hours, lists, exact rating totals, owner feed | **Partly.** Submit is built. Edit, "my reviews", owner feed and server review state are pending |
| Customer–salon chat | One thread per customer and salon, unread counts, block, report, socket events | **Pending.** The app only has the older customer–barber chat |
| Booking reads | Extra display fields on list and detail responses | Screens exist. New fields are optional to use |
| Price quote | Read-only total and deposit preview | **Keep redemption off** (see 4.5) |
| Salon categories, barber weekly schedule | Previously returned `501` | **Pending.** No screen calls them |
| Statistics | Barber, owner-per-barber and salon statistics | **Built.** Salon screen is blocked by a backend bug (see 7.5) |

---

## 2. Common rules

**Base URL:** `http://<server>:5000` (health check: `GET /api/v1/health`).

**Authentication:** send `Authorization: Bearer <accessToken>` except where an endpoint says **Public**. The user is always taken from the token.

**Success**
```json
{ "success": true, "message": "optional", "data": {} }
```

**Errors are not all the same shape.** Read them in this order:
```js
const message = body?.error?.message || body?.message || 'Something went wrong';
const code = body?.error?.code; // may be undefined
```

| Source | Shape |
| --- | --- |
| Validation, auth, role checks, statistics | `{ success:false, error:{ code, message } }` with no top-level `message` |
| Reviews, chat, quote | both `message` and `error:{ code, message }` |
| Booking reads, loyalty, completion, `/api/customer/*` | `{ success:false, message }` only |

**Auth errors (all protected routes)**

| Status | Code |
| --- | --- |
| 401 | `AUTH_HEADER_MISSING`, `TOKEN_FORMAT_INVALID`, `INVALID_TOKEN`, `TOKEN_EXPIRED` |
| 403 | `ACCESS_DENIED` (wrong role), `USER_NOT_FOUND` (deleted account) |

Owner routes also require an approved salon owner: `SALON_APPROVAL_PENDING` or `SALON_REQUEST_REJECTED` (403).

**Request bodies reject unknown fields** (Joi validation). Send only the fields listed.

---

## 3. API reference

IDs below are shown as `<bookingId>` and so on.

### 3.1 Loyalty

#### `GET /api/customer/me/loyalty`
Auth: signed-in user.

```json
{ "success": true, "data": {
  "balance": 8, "completedCount": 1, "visitsUntilBonus": 4,
  "redeemablePoints": 0, "nextExpiryAt": null } }
```
(`redeemablePoints` is the balance in whole blocks of 100 (0 above because the balance is under 100). Spending is described in `loyaltyPointsDocumentation.md`.)
A new member gets `balance: 0`, `completedCount: 0`, `visitsUntilBonus: 5`.

#### `GET /api/customer/me/loyalty/history?page=1&limit=10`
Auth: signed-in user. Newest first. `limit` is capped at 100; bad values fall back to defaults.

```json
{ "success": true, "data": {
  "items": [ {
    "_id": "<entryId>", "bookingId": "<bookingId>", "type": "EARN",
    "points": 8, "balanceAfter": 8, "reason": "Visit completed",
    "createdAt": "2026-12-17T04:48:49.196Z" } ],
  "page": 1, "limit": 10, "total": 1, "totalPages": 1 } }
```
`type` is `EARN` or `ADJUST` today (`ADJUST` is the one-time opening balance for points earned before this change). `REDEEM` rows are created when points are spent (phase 13) and `ADJUST` also marks points returned after a refund. `EXPIRE` is not used: points do not expire.

#### `PATCH /api/bookings/:bookingId/complete`
Auth: **Barber** assigned to the booking. No body. This is what awards points.

```json
{ "success": true,
  "message": "Service completed. Customer earned 8 loyalty points.",
  "data": {
    "bookingId": "<bookingId>", "status": "COMPLETED",
    "completedAt": "2026-12-17T04:48:49.181Z", "pointsAwarded": 8,
    "message": "Service completed. Customer earned 8 loyalty points." } }
```

| Status | Message |
| --- | --- |
| 404 | `Booking not found or doesn't belong to you` |
| 400 | `Booking must be IN_PROGRESS before completing` |

**Rules:** 1 point per Rs 100 (rounded down) plus 20 points on every 5th completed visit. Repeating the call returns the same result and awards nothing more.

### 3.2 Reviews

**Rules:** `rating` is a whole number 1–5. `comment` is optional, at most 500 characters. A review can be submitted within **14 days** of completion and edited within **24 hours** of submission. One review per booking.

#### `POST /api/reviews`
Auth: **Customer** who owns the completed booking.

```json
{ "bookingId": "<bookingId>", "rating": 5, "comment": "Great cut" }
```
`201`
```json
{ "success": true, "message": "Review submitted successfully", "data": {
  "_id": "<reviewId>", "bookingId": "<bookingId>", "rating": 5, "comment": "Great cut",
  "createdAt": "2026-12-17T04:48:49.278Z", "updatedAt": "2026-12-17T04:48:49.278Z",
  "editableUntil": "2026-12-18T04:48:49.278Z", "canEdit": true } }
```

| Status | `error.code` | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | for example `Rating must be a whole number` |
| 400 | `INVALID_BOOKING` | not found, not completed, or not yours |
| 409 | `ALREADY_REVIEWED` | booking already has a review |
| 422 | `REVIEW_WINDOW_CLOSED` | more than 14 days after completion |

`POST /api/customer/me/reviews` also works, but its errors carry only `message` (the code text). Prefer `/api/reviews`.

#### `PATCH /api/reviews/:reviewId`
Auth: **Customer**, author only. Send at least one of `rating`, `comment`.

```json
{ "rating": 4 }
```
Returns `200`, message `Review updated successfully`, with the same `data` shape as above. `editableUntil` does not move.

| Status | `error.code` |
| --- | --- |
| 400 | `VALIDATION_ERROR` (empty body) |
| 404 | `REVIEW_NOT_FOUND` (also for another customer's review) |
| 422 | `EDIT_WINDOW_CLOSED` |

#### `GET /api/customer/me/reviews?page=1&limit=10`
Auth: signed-in user.
```json
{ "success": true, "data": {
  "reviews": [ { "_id": "<reviewId>", "bookingId": "<bookingId>", "rating": 4, "comment": "Great cut",
    "createdAt": "…", "updatedAt": "…", "editableUntil": "…", "canEdit": true } ],
  "page": 1, "limit": 10, "total": 1, "totalPages": 1 } }
```

#### Barber review lists

| Endpoint | Auth | Note |
| --- | --- | --- |
| `GET /api/reviews/barber/:barberProfileId` | Customer | |
| `GET /api/customer/barbers/:barberProfileId/reviews` | Signed-in | same data |
| `GET /api/reviews/barber` | Barber | own reviews |

Query: `page`, `limit`.
```json
{ "success": true, "data": {
  "reviews": [ {
    "_id": "<reviewId>", "bookingId": "<bookingId>",
    "customerId": { "_id": "<userId>", "name": "Sara Khan" },
    "barberId": "<barberUserId>", "branchId": "<branchId>",
    "rating": 4, "comment": "Great cut",
    "aiSentiment": "PENDING", "aiConfidence": null, "deletedAt": null,
    "createdAt": "…", "updatedAt": "…", "__v": 0 } ],
  "total": 1, "page": 1, "limit": 10, "totalPages": 1,
  "stats": { "averageRating": 4, "totalRatings": 1,
    "fiveStar": 0, "fourStar": 1, "threeStar": 0, "twoStar": 0, "oneStar": 0 } } }
```
`customerId` may also include `profilePhoto`.

#### `GET /api/customer/salons/:branchId/reviews?page=1&limit=10`
**Public.** Review items are the same as above.
```json
{ "success": true, "message": "Salon reviews fetched successfully", "data": {
  "stats": { "averageRating": 4, "totalRatings": 1, "fiveStar": 0, "fourStar": 1, "threeStar": 0, "twoStar": 0, "oneStar": 0 },
  "page": 1, "limit": 10, "total": 1, "totalPages": 1,
  "salonId": "<branchId>", "salonName": "Test Salon", "avgRating": 4, "ratingCount": 1,
  "reviews": [],
  "pagination": { "page": 1, "limit": 10, "totalReviews": 1, "totalPages": 1 } } }
```
Errors: 400 (invalid ID or page values), 404 `Salon not found`.

#### `GET /api/customer/barbers/:barberProfileId/rating`
Auth: signed-in user.
```json
{ "success": true, "message": "Barber rating fetched successfully", "data": {
  "barberId": "<barberProfileId>", "averageRating": 4, "totalRatings": 1,
  "ratingBreakdown": { "1": 0, "2": 0, "3": 0, "4": 1, "5": 0 } } }
```

#### `GET /api/owner/reviews?page=1&limit=10&branchId=<optional>`
Auth: **approved salon owner**. Without `branchId`, covers all the owner's salons. No customer details are returned.
```json
{ "success": true, "message": "Reviews fetched successfully", "data": {
  "reviews": [ { "_id": "<reviewId>", "barberId": "<barberUserId>", "branchId": "<branchId>",
    "rating": 4, "comment": "Great cut", "createdAt": "…" } ],
  "page": 1, "limit": 10, "total": 1, "totalPages": 1,
  "stats": { "averageRating": 4, "totalRatings": 1, "fiveStar": 0, "fourStar": 1, "threeStar": 0, "twoStar": 0, "oneStar": 0 } } }
```
Errors: 403 `UNAUTHORIZED` (not your salon), 404 `BRANCH_NOT_FOUND`.

### 3.3 Customer–salon chat

Base path `/api/chat/conversations`. Roles: **Customer** or **Salon owner** (barbers get 403). `/api/customer/me/conversations` is the same router.

| Method and path | Who | Body / query | Success |
| --- | --- | --- | --- |
| `POST /` | Customer | `{ "bookingId" }` | 200 conversation |
| `GET /` | Both | `page` (1), `limit` (10, max 100) | 200 list |
| `GET /:id/messages` | Both | `limit` (20, max 100), `after` **or** `before` | 200 messages |
| `POST /:id/messages` | Both | `{ "clientMessageId", "text" }` | 201 message |
| `PATCH /:id/read` | Both | `{ "throughSequence": 1 }` | 200 |
| `PATCH /:id/block` | Both | `{ "blocked": true }` | 200 |
| `POST /:id/report` | Both | `{ "messageId", "reason" }` | 201 |

**Validation:** `text` 1–1000 characters after trimming. `clientMessageId` required, at most 100. `reason` 3–500. At most 30 new messages per minute per sender.

**Open** (the booking must be `CONFIRMED`, `IN_PROGRESS` or `COMPLETED`)
```json
{ "success": true, "data": {
  "_id": "<conversationId>", "branchId": "<branchId>", "branchName": "Test Salon",
  "counterpartName": "Test Salon", "canSend": true, "isBlocked": false, "unreadCount": 0 } }
```
**List**
```json
{ "success": true, "data": {
  "conversations": [ {
    "_id": "<conversationId>", "branchId": "<branchId>", "branchName": "Test Salon",
    "counterpartName": "Sara Khan", "canSend": true, "isBlocked": false, "unreadCount": 1,
    "lastMessage": { "text": "Hello", "createdAt": "…" } } ],
  "page": 1, "limit": 10, "total": 1, "totalPages": 1 } }
```
`lastMessage` is absent until a message exists.

**Send** (retrying with the same `clientMessageId` returns the saved message)
```json
{ "success": true, "data": {
  "_id": "<messageId>", "conversationId": "<conversationId>", "clientMessageId": "m-1",
  "sequence": 1, "senderRole": "CUSTOMER", "text": "Hello", "createdAt": "…" } }
```
**Messages** (oldest first; `after` and `before` take a `sequence` number and exclude it)
```json
{ "success": true, "data": { "messages": [ { "…": "same shape as Send" } ], "nextCursor": 1, "hasMore": false } }
```
**Read**
```json
{ "success": true, "data": { "conversationId": "<conversationId>", "throughSequence": 1, "unreadCount": 0, "totalUnreadCount": 0 } }
```
**Block** (`isBlocked` means *you* blocked; `canSend` is false if either side did)
```json
{ "success": true, "data": { "conversationId": "<conversationId>", "isBlocked": true, "canSend": false } }
```
**Report**
```json
{ "success": true, "data": { "reportId": "<reportId>", "status": "RECEIVED" } }
```

| Status | `error.code` |
| --- | --- |
| 400 | `VALIDATION_ERROR` |
| 403 | `CHAT_NOT_AVAILABLE`, `CHAT_BLOCKED`, `ACCESS_DENIED` |
| 404 | `BOOKING_NOT_FOUND`, `CONVERSATION_NOT_FOUND`, `MESSAGE_NOT_FOUND` |
| 429 | `RATE_LIMITED` |

**Socket.IO** (connect with `auth: { token }`)

| Event | Direction | Payload | Reply |
| --- | --- | --- | --- |
| `salon:join` | client → server | `{ conversationId }` | ack `{ success, data:{ conversationId } }` |
| `salon:send` | client → server | `{ conversationId, clientMessageId, text }` | ack `{ success, data: message }` |
| `salon:message` | server → client | message object | |
| `salon:read` | server → client | `{ conversationId, throughSequence }` | |
| `salon:leave` | client → server | `{ conversationId }` | ack |

A failed ack is `{ success:false, message:"CHAT_BLOCKED" }` (the code text). The socket events have **not been tested**.

### 3.4 Booking reads

| Endpoint | Query | Auth |
| --- | --- | --- |
| `GET /api/bookings` | `page`, `limit` (1–100) | Customer |
| `GET /api/bookings/upcoming` | same | Customer |
| `GET /api/bookings/past` | same | Customer |
| `GET /api/bookings/:bookingId` | | Customer |

List response (`data.bookings[]`):
```json
{ "success": true, "data": { "bookings": [ {
  "_id": "<bookingId>", "customerId": "<userId>",
  "barberId": { "_id": "<barberUserId>", "name": "Ali" },
  "branchId": { "_id": "<branchId>", "name": "Test Salon", "address": "Street 1" },
  "statusId": { "_id": "<statusId>", "name": "CONFIRMED", "type": "BOOKING" },
  "bookingDate": "2099-01-05T00:00:00.000Z", "startTime": "11:00", "endTime": "11:30",
  "totalAmount": 800, "depositAmount": 240,
  "services": [ { "serviceId": "<serviceId>", "name": "Haircut", "price": 800, "durationMinutes": 30 } ],
  "appointmentCode": "123456", "createdAt": "…", "updatedAt": "…",
  "barberProfileId": "<barberProfileId>", "barberName": "Ali", "branchName": "Test Salon" } ],
  "total": 4, "page": 1, "limit": 1, "totalPages": 4 } }
```
**Read the status from `statusId.name`.** There is no `status` field on these responses.

`past` adds per booking:
```json
{ "completedAt": "2026-11-27T04:48:49.099Z", "review": null, "canReview": false, "canEditReview": false }
```
`review` has the shape returned by `POST /api/reviews`.

Detail adds:
```json
{ "canCancel": true, "canReschedule": false, "proposal": null, "refund": null }
```
`refund` is `{ status, amount }` for cancelled bookings. `proposal` and `canReschedule` belong to rescheduling, which this guide does not cover. In the detail response each `services[].serviceId` is an object.

Errors: 400 invalid ID or page values, 404 `Booking not found`.

### 3.5 Price quote

#### `POST /api/bookings/quote`
Auth: Customer.

| Field | Rule |
| --- | --- |
| `barberProfileId` | required, 24-character ID |
| `serviceIds` | required, at least one, no duplicates |
| `date` | optional, `YYYY-MM-DD` |
| `startTime` | optional, `HH:mm` |
| `redeemPoints` | optional whole number, default 0. Above 0 it needs `date` and `startTime`, is a multiple of 100, and returns a real `quoteId` (see `loyaltyPointsDocumentation.md`) |

```json
{ "barberProfileId": "<barberProfileId>", "serviceIds": ["<serviceId>"] }
```
```json
{ "success": true, "data": {
  "subtotal": 800, "discountAmount": 0, "pointsToRedeem": 0, "totalAmount": 800,
  "depositAmount": 240, "currency": "PKR", "quoteId": null,
  "expiresAt": "2026-12-17T04:53:49.654Z" } }
```

| Status | `error.code` |
| --- | --- |
| 400 | `VALIDATION_ERROR`, `INVALID_SERVICES` |
| 404 | `BARBER_NOT_FOUND` |
| 409 | `INSUFFICIENT_POINTS`, `POINTS_EXCEED_DISCOUNT_CAP`, `REDEMPTION_UNAVAILABLE` |
| 400 | `INVALID_POINTS_INCREMENT`, `QUOTE_TIME_REQUIRED`, `START_TIME_PASSED` |

The quote does not check or reserve the time slot.

### 3.6 Categories and weekly schedule

Both are **Public**.

`GET /api/customer/salons/:branchId/categories`
```json
{ "success": true, "data": [ { "_id": "<categoryId>", "name": "Hair", "description": "Hair services" } ] }
```
`GET /api/customer/barbers/:barberProfileId/schedule`
```json
{ "success": true, "data": { "barberId": "<barberProfileId>", "schedules": [
  { "dayOfWeek": "MONDAY", "startTime": "10:00", "endTime": "20:00",
    "breakStart": "14:00", "breakEnd": "14:30", "isWorkingDay": true } ] } }
```
Errors: 400 invalid ID, 404 `Barber not found`.

### 3.7 Statistics

| Endpoint | Auth | Query |
| --- | --- | --- |
| `GET /api/barber/statistics` | Barber linked to a salon | `period` = `week` (default), `month`, `year` |
| `GET /api/owner/statistics` | Approved owner | `branchId` (required), `period` |
| `GET /api/owner/barbers/:barberProfileId/statistics` | Approved owner | `branchId` (required), `period` |

```json
{ "success": true, "message": "Salon statistics fetched successfully", "data": {
  "period": "week", "from": "…", "to": "…",
  "summary": {
    "totalAppointments": 0, "completedAppointments": 0, "cancelledAppointments": 0,
    "rejectedAppointments": 0, "noShowAppointments": 0, "expiredAppointments": 0,
    "pendingRequests": 0, "upcomingAppointments": 0, "totalRevenue": 0,
    "averageBookingValue": 0, "uniqueCustomers": 0, "completionRate": 0 },
  "revenueTrend": [ { "label": "Fri", "revenue": 0, "appointments": 0 } ],
  "peakHours": [], "topServices": [], "topBarbers": [],
  "rating": { "average": 4, "count": 1 } } }
```
- Owner endpoints also return `data.branchId`. Revenue and completed visits stop at today (PKT), like the bars; other counts include tomorrow. `year` starts on the 1st of the month 11 months back, so the totals equal the 12 bars.
- Item shapes: `peakHours` `{label, appointments}`, `topServices` `{name, appointments, revenue}`, `topBarbers` `{id, name, appointments, revenue}`.
- `topBarbers` appears only on the salon endpoint. The owner-barber endpoint adds `barber: {_id, name}`.
- `revenueTrend` has 7 entries for week, 4 for month, 12 for year.

| Status | `error.code` |
| --- | --- |
| 400 | `VALIDATION_ERROR` (`branchId is required`) |
| 403 | `FORBIDDEN` |
| 404 | `BRANCH_NOT_FOUND`, `BARBER_NOT_FOUND`, `PROFILE_NOT_FOUND` |

---

## 4. Frontend integration guide

Existing helpers: `src/services/api.js` (Axios) and `src/m5/contract.js` (`request`, `messageOf`, `statusOf`, `supports`). `request(token, 'GET', 'customer/me/loyalty')` calls `/api/customer/me/loyalty` and returns `data`. `src/m5/Panel.js` has `useResource`, `State`, `Pager` and `useAction` for loading, retry and double-tap protection.

For every screen handle: **loading, empty, success, error with retry**, and clear stored data on logout or account switch.

### 4.1 Rewards (built)
- **Screen:** Customer → Profile → Rewards.
- **Calls:** summary and history.
- **Flow:** open Profile → Rewards → balance and visits to next bonus → paged history.
- **Pending:** nothing required. Refetch on reopen so a newly completed visit appears.

### 4.2 Submit and edit a review
- **Screen:** Customer → Bookings → Past (`BookingScreen.js`).
- **Built:** a "Write review" modal calling `POST /api/reviews` through `useReviewStore`.
- **Pending:**
  1. Show "Write review" from `booking.canReview`. Today the app hides it using a local list that is lost on restart, so reviewed or expired visits show the button again.
  2. Show the saved `booking.review`, and "Edit" when `booking.canEditReview`; call `PATCH /api/reviews/<review._id>`.
  3. Read errors from `error.message` too; validation errors have no top-level `message`.
  4. After submit or edit, refetch past bookings.
- **States:** disable the button while sending; 409 → refetch; 422 → show the message and remove the action.

### 4.3 Owner reviews (pending)
- **Screen:** `OwnerReviewsScreen` exists but takes its data through props, and I found no code that loads it.
- **To do:** add a container that calls `GET /api/owner/reviews` and passes `reviews`, `loading`, `error`, `onRetry`, `onRefresh`.
- **Do not wire reply.** The screen has `onReply` and "Replied / Unreplied" filters, but there is **no reply API**.

### 4.4 Customer–salon chat (pending)
The current chat screens use the older customer–barber endpoints (`/api/chat/:bookingId`). Keep them. Salon chat needs its own service and screens.

**Screens:** "Message salon" button on a confirmed or completed booking; conversation list (customer and owner; the owner app has no inbox yet); conversation screen with block and report.

**Flow**
1. Customer taps "Message salon" → `POST /conversations {bookingId}` → open the returned `_id`.
2. `GET /:id/messages` → render oldest first.
3. Emit `salon:join`; listen for `salon:message` and `salon:read`.
4. Send: generate one `clientMessageId` (`requestId()` in `contract.js`), show the message as pending, POST (or `salon:send`). On failure retry with the **same** ID.
5. Deduplicate incoming messages by `_id`.
6. After showing messages, `PATCH /:id/read` with the highest `sequence`.
7. On reconnect, `GET ?after=<last sequence>` until `hasMore` is false.
8. Disable the input when `canSend` is false. Emit `salon:leave` on exit.

There is no push notification for a message received while offline.

### 4.5 Booking screens
- Keep reading `statusId.name`. `barberName`, `branchName`, `barberProfileId` are available if wanted.
- Redemption is implemented on the backend (phase 13, see `loyaltyPointsDocumentation.md`). Enable `redemption` in `EXPO_PUBLIC_M5_FEATURES` only after the frontend test sequence there passes.
- Bookings now carry `subtotal`, `discountAmount` and `pointsRedeemed`; `totalAmount` is the discounted price.

### 4.6 Categories and schedule (pending)
Optional: category filter on `SalonDetailsScreen`, weekly hours on the barber card. Treat an empty array as "not set".

### 4.7 Older barber chat
The message limit is now **1000** characters (was 2000). `ChatScreen.js` should set `maxLength={1000}`.

### 4.8 Statistics (built)
- **Screens:** Barber profile → Personal Statistics; Owner → Staff → barber → View statistics; Owner → Hub → Salon statistics.
- The salon screen calls `GET /api/owner/salons` unless a `branchId` route param is passed, and that endpoint currently fails (7.5).

---

## 5. Frontend testing guide

**Setup**
1. Fill the repo-root `.env`. From `backend/`: `npm install`, `node scripts/seedStatuses.js` (fresh database), `npm run dev`.
2. Set the app's API base URL to your computer's LAN address, then start Expo.
3. You need a customer, a barber linked to a salon with schedule and services, and the salon's approved owner (`node scripts/seedTestData.js` creates test users).

### Built today

| # | Steps | Expected |
| --- | --- | --- |
| F1 | New customer → Profile → Rewards | 0 points, 5 visits to bonus, empty history |
| F2 | Book → barber accepts → pay → barber starts and completes a Rs 800 visit → reopen Rewards | 8 points, one history row |
| F3 | Complete four more Rs 800 visits | 60 points; fifth row is +28 |
| F4 | Bookings → Past | Status shows as text (`COMPLETED`), "Write review" visible |
| F5 | Submit 5 stars with a comment | Success alert |
| F6 | Restart the app and submit again for the same visit | "You have already reviewed this booking" |
| F7 | Barber → Reviews | New review and average shown |
| F8 | Barber → Profile → Personal Statistics, switch week / month / year | Loads without error |
| F9 | Owner → Staff → barber → View statistics | Loads without error |
| F10 | Existing booking chat: send a message both ways | Still works |
| F11 | Turn off the server, open Rewards | Error with Retry; Retry works after restart |

### After the pending screens are built

| # | Steps | Expected |
| --- | --- | --- |
| P1 | Edit a review within 24 hours | New rating shown; average updates |
| P2 | Open a review older than 24 hours | No Edit button |
| P3 | Past visit older than 14 days | No "Write review" |
| P4 | Customer messages salon; owner opens inbox | Unread 1, then 0 after opening |
| P5 | Same salon, second booking → "Message salon" | Same thread |
| P6 | Send with network off, then retry | One message only |
| P7 | Customer blocks; owner sends | Owner cannot send |
| P8 | Owner reviews screen | Reviews and totals; no customer contact details |

---

## 6. Postman testing

**Environment variables:** `baseUrl`, `customerToken`, `barberToken`, `ownerToken`, `bookingId`, `barberProfileId`, `serviceId`, `branchId`, `reviewId`, `conversationId`, `messageId`. Get tokens with your existing login request.

**Save IDs automatically** (Tests tab):
```js
// after POST /api/reviews
pm.environment.set('reviewId', pm.response.json().data._id);
// after POST /api/chat/conversations
pm.environment.set('conversationId', pm.response.json().data._id);
// after POST .../messages
pm.environment.set('messageId', pm.response.json().data._id);
```

**Prepare a booking**

| Step | Token | Request |
| --- | --- | --- |
| 0a | Customer | `POST {{baseUrl}}/api/bookings` (your existing booking request) |
| 0b | Barber | `PATCH {{baseUrl}}/api/bookings/{{bookingId}}/accept` |
| 0c | Customer | `PATCH {{baseUrl}}/api/bookings/{{bookingId}}/pay` |
| 0d | Barber | `PATCH {{baseUrl}}/api/bookings/{{bookingId}}/start` body `{"customerPresent": true}` |

### Sequence A: loyalty and reviews

| # | Token | Request and body | Expect |
| --- | --- | --- | --- |
| 1 | Customer | `GET /api/customer/me/loyalty` | 200, note `balance` |
| 2 | Barber | `PATCH /api/bookings/{{bookingId}}/complete` | 200, `pointsAwarded` |
| 3 | Barber | repeat 2 | 200, same values |
| 4 | Customer | `GET /api/customer/me/loyalty/history` | one `EARN` row for the booking |
| 5 | Customer | `POST /api/reviews` `{"bookingId":"{{bookingId}}","rating":4.5}` | 400 `VALIDATION_ERROR` |
| 6 | Customer | `POST /api/reviews` `{"bookingId":"{{bookingId}}","rating":5,"comment":"Great cut"}` | 201, `canEdit: true` |
| 7 | Customer | repeat 6 | 409 `ALREADY_REVIEWED` |
| 8 | Customer | `PATCH /api/reviews/{{reviewId}}` `{"rating":4}` | 200 |
| 9 | Customer | `PATCH /api/reviews/{{reviewId}}` `{}` | 400 |
| 10 | Customer | `GET /api/customer/me/reviews` | rating 4 |
| 11 | Customer | `GET /api/customer/barbers/{{barberProfileId}}/rating` | totals include it |
| 12 | Owner | `GET /api/owner/reviews` | review listed |
| 13 | Customer | `GET /api/bookings/past` | `review` filled, `canReview: false` |

`upcoming` and `past` are split by date and time, so a visit completed before its end time stays in `upcoming` until then.

### Sequence B: salon chat

| # | Token | Request and body | Expect |
| --- | --- | --- | --- |
| 1 | Customer | `POST /api/chat/conversations` `{"bookingId":"{{bookingId}}"}` | 200 |
| 2 | Customer | `POST /api/chat/conversations/{{conversationId}}/messages` `{"clientMessageId":"m-1","text":"Hello"}` | 201, `sequence: 1` |
| 3 | Customer | repeat 2 | 201, same `_id` |
| 4 | Customer | same, 1001-character text, new ID | 400 |
| 5 | Owner | `GET /api/chat/conversations` | `unreadCount: 1` |
| 6 | Owner | `GET …/messages?limit=20` | one message |
| 7 | Owner | `GET …/messages?after=1&before=2` | 400 |
| 8 | Owner | `PATCH …/read` `{"throughSequence":1}` | `unreadCount: 0` |
| 9 | Another owner | `GET …/messages` | 404 |
| 10 | Barber | `GET /api/chat/conversations` | 403 |
| 11 | Customer | `PATCH …/block` `{"blocked":true}` | `canSend: false` |
| 12 | Owner | send a new message | 403 `CHAT_BLOCKED` |
| 13 | Customer | `PATCH …/block` `{"blocked":false}` | `canSend: true` |
| 14 | Owner | `POST …/report` `{"messageId":"{{messageId}}","reason":"Spam message"}` | 201 `RECEIVED` |

### Sequence C: other endpoints

| # | Token | Request | Expect |
| --- | --- | --- | --- |
| 1 | Customer | `POST /api/bookings/quote` `{"barberProfileId":"{{barberProfileId}}","serviceIds":["{{serviceId}}"]}` | 200, deposit 30% |
| 2 | Customer | same with `"redeemPoints":5` | 400 `QUOTE_TIME_REQUIRED` (add date and startTime and 100 points for a real quote) |
| 3 | Customer | `GET /api/bookings/{{bookingId}}` | detail fields present |
| 4 | none | `GET /api/customer/salons/{{branchId}}/categories` | 200 |
| 5 | none | `GET /api/customer/barbers/{{barberProfileId}}/schedule` | 200 |
| 6 | Barber | `GET /api/barber/statistics?period=week` | 200 |
| 7 | Owner | `GET /api/owner/statistics?branchId={{branchId}}` | 200 |
| 8 | Owner | `GET /api/owner/statistics` | 400 `branchId is required` |
| 9 | Owner | `GET /api/owner/salons` | **500 today** (known bug) |
| 10 | none | `GET /api/customer/me/loyalty` | 401 `AUTH_HEADER_MISSING` |

---

## 7. Dependencies, logic and known gaps

### 7.1 Setup
- Run the backend from `backend/`; it loads `../.env`.
- Booking statuses must be seeded.
- New collections: `loyaltyentries`, `chatreports`. Conversations and messages gained salon fields. New unique indexes are created by Mongoose at startup; keep auto-indexing on, because duplicate protection depends on them.
- No new npm packages.
- Tests: `npm test`. The new tests are `tests/unit/customerModules.test.js`, `customerRoutes.test.js` and `statistics.test.js`.

### 7.2 Status transitions used here
```
IN_PROGRESS --(barber completes)--> COMPLETED --> points awarded, review window opens
CONFIRMED | IN_PROGRESS | COMPLETED --> salon chat can be opened
```

### 7.3 Edge cases
- Two simultaneous completions give one award.
- Visits completed **before** this change cannot be completed again (400).
- A review for an old visit without a recorded end time is judged from its last update time.
- Ratings are recalculated from the reviews and stored with two decimals. Older stored values change when that barber or salon next gets a review or edit.
- A salon chat thread stays with the salon; the current salon owner is checked on every request.
- Reports are only stored. There is no moderation screen or API.

### 7.4 Not implemented
- Expiring points (decided: points do not expire). Redeeming is done, see `loyaltyPointsDocumentation.md`.
- Offline push for chat messages.
- Owner replies to reviews.
- Booking `revision` numbers.
- Hairstyle recommendations (still `501`).

### 7.5 Known bugs affecting integration
- `GET /api/owner/salons` returns 500: the service calls `findBranchesByOwnerId`, which does not exist. This blocks the salon statistics screen when no `branchId` is passed, and any screen that needs the salon list.
- Push tokens are not saved (the user model lacks the field).
