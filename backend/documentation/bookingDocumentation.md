# Trimly Booking Module Documentation

Last updated: 2026-12 (backend)

This document describes how booking works in the Trimly backend: the lifecycle, the rules, the background jobs, the queue, and the APIs. It separates what is **implemented** from what is **planned** so nobody has to guess.

## Status legend

| Tag | Meaning |
| --- | --- |
| **Implemented** | Exists in the code today and behaves as described. |
| **Planned** | Agreed design, not yet written. Names marked *provisional* may change. |
| **Proposed** | Recommended but not yet confirmed by the team. |
| **Pending** | Known to be unfinished or defective. To be documented in detail once fixed. |

---

## 1. Core rules (Implemented)

| Rule | Value |
| --- | --- |
| Time zone | `Asia/Karachi` (UTC+5). Dates are stored as UTC midnight (`YYYY-MM-DDT00:00:00.000Z`). Times are `HH:MM` strings. |
| Deposit | 30% of the total price (`depositAmount = totalAmount * 0.3`). |
| Barber accept timer | 2 minutes (`PENDING_BARBER`). |
| Customer payment timer | 3 minutes (`PENDING_CUSTOMER`). |
| Cleanup buffer | 15 minutes added after every booking. |
| Booking `endTime` | `startTime + sum(service durations) + 15 min buffer`. The stored `endTime` therefore **includes** the buffer. |
| Multiple services | A booking accepts one or more `serviceIds`. Durations and prices are summed. A snapshot (name, price, duration) is stored on the booking. |
| Payments | Mock only (JazzCash/Easypaisa are not integrated). The pay endpoint simply confirms the booking. |
| Slot uniqueness | A unique partial index prevents two active bookings with the same `barberId + bookingDate + startTime` (`unique_active_booking_slot`). A duplicate-key error is how a booking race is detected. |
| Status dictionary | Statuses live in the `statuses` collection and must be seeded (`scripts/seedStatuses.js`) before booking works. |

### Booking statuses (type `BOOKING`)

| Status | Meaning | Blocks the barber's slot? |
| --- | --- | --- |
| `PENDING_BARBER` | Waiting for the barber to accept (2 min hold). | Yes, while `holdExpiresAt` is in the future. |
| `PENDING_CUSTOMER` | Barber accepted, waiting for the deposit (3 min hold). | Yes, while `holdExpiresAt` is in the future. |
| `PENDING_BARBER_APPROVAL` | Off-peak booking, paid, waiting for the barber. | Yes. |
| `PENDING_CUSTOMER_RESCHEDULE` | Barber proposed a new time, waiting for the customer. | Yes. |
| `CONFIRMED` | Deposit paid, appointment code issued. | Yes. |
| `IN_PROGRESS` | Barber started the service. | Yes. |
| `COMPLETED` | Service finished. | Yes. |
| `CANCELLED`, `REJECTED`, `EXPIRED`, `NO_SHOW` | Terminal, slot is free again. | No. |

This blocking list is identical in `availabilityService`, `requestBookingService`, `offPeakBookingService` and the queue promotion job.

---

## 2. Working-hours flow (Implemented)

Used when the customer books a slot while the barber is on shift.

```
Customer picks services, date, slot
        |
POST /api/bookings                       -> status PENDING_BARBER (2 min hold)
        |  socket "booking:new-request" is sent to the barber
        |
Barber:  PATCH /:id/accept   -> PENDING_CUSTOMER (3 min hold)
         PATCH /:id/reject   -> REJECTED (slot released)
         (no answer in 2 min) -> EXPIRED by cron
        |
Customer: PATCH /:id/pay      -> CONFIRMED + appointment code + notifications
          (no payment in 3 min) -> EXPIRED by cron
        |
Barber:  PATCH /:id/start     -> IN_PROGRESS   (requires customerPresent = true)
         PATCH /:id/complete  -> COMPLETED     (loyalty: +1 point per 100 PKR)
         PATCH /:id/no-show   -> NO_SHOW       (only from CONFIRMED)
```

### What `POST /api/bookings` validates (`requestBookingWithTimer`)

In this order:

1. `barberProfileId` is a valid id, `serviceIds` is a non-empty array of unique valid ids, `startTime` is `HH:MM`, `date` is a real `YYYY-MM-DD`.
2. The barber exists and is not on an owner-set leave covering the date (`BARBER_UNAVAILABLE_ON_DATE`).
3. All services belong to the barber's branch (`INVALID_SERVICES`).
4. Total duration, price and the buffer-inclusive `endTime` are calculated. A booking that would pass midnight is rejected (`INVALID_BOOKING_DURATION`).
5. **Weekly schedule validation (Implemented, added 2026-12):**
   - No schedule row for that weekday, or `isWorkingDay === false` -> `BARBER_NOT_WORKING_THIS_DAY`.
   - Service start outside the working hours, or too far past closing (see below) -> `OUTSIDE_WORKING_HOURS`.
   - Service window overlaps the scheduled break -> `OVERLAPS_BREAK`.
   - The service end (start + duration, **without** the buffer) is used for these three checks. The slots API is stricter (it uses the buffer-inclusive end for breaks), so a slot it offers is never rejected here.
   - **Closing-time rule (updated):** a booking may start before closing and run past it by up to 60 minutes. It is rejected with `OUTSIDE_WORKING_HOURS` only when it starts before opening, starts at or after closing, or ends more than 60 minutes after closing. A booking whose service ends after closing is stored with `exceedsWorkingHours: true` (section 4.4).
6. The service window overlaps one of the barber's dynamic breaks for the day (`BARBER_ON_BREAK`).
7. Conflict check against existing bookings using the blocking list above. On conflict the customer is **added to the queue** instead of failing (section 5).
8. The booking is created as `PENDING_BARBER` with a 2-minute `holdExpiresAt`. A duplicate-key error at this step also sends the customer to the queue.

### Error codes returned by `POST /api/bookings`

| Code / message | HTTP | Meaning |
| --- | --- | --- |
| `BARBER_NOT_FOUND` | 404 | Invalid or unknown barber. |
| `INVALID_SERVICES` | 400 | Empty, duplicated, invalid or foreign service ids. |
| `INVALID_START_TIME`, `INVALID_DATE`, `INVALID_BOOKING_DURATION` | 400 | Malformed input. |
| `BARBER_UNAVAILABLE_ON_DATE` | 400 | Owner marked the barber unavailable on that date. |
| `BARBER_ON_BREAK` | 400 | Overlaps a dynamic break. |
| `BARBER_NOT_WORKING_THIS_DAY` | 400 | No working schedule that day. |
| `OUTSIDE_WORKING_HOURS` | 400 | Outside the weekly working hours. |
| `OVERLAPS_BREAK` | 409 | Overlaps the scheduled weekly break. |
| `SLOT_NOT_AVAILABLE` | 409 | Slot already taken. |
| `PENDING_STATUS_NOT_FOUND` | 500 | Statuses are not seeded. |

Known gap: `QUEUE_FULL` and `QUEUE_STATUS_NOT_FOUND` thrown by the queue are not mapped in this controller, so they currently surface as a generic 500.

### Successful response shape

A normal booking returns `201` with `bookingId`, `customerId`, `barberId`, `branchId`, `services`, `date`, `startTime`, `endTime`, `totalDuration`, `blockedDuration`, `bufferMinutes`, `totalAmount`, `depositAmount`, `holdExpiresAt`, `status: "PENDING_BARBER"` and a `message`.

A queued request also returns `201`, but with `queued: true`, `queueId`, `position` and a `message` (section 5). Clients must check `data.queued` before treating the response as a booking.

---

## 3. Non-working-hours (off-peak) flow

**Status: Pending.** The business rule is defined, the endpoints exist, but the implementation is being repaired and will be documented in detail once it is fixed.

Business rule (from `Trimly.md`):

- Customers can book advance slots for the next operating day by paying the 30% deposit immediately.
- The 2-minute and 3-minute timers are bypassed.
- The barber accepts or rejects before the appointment, no later than 1 hour before the start time.
- A rejection creates a refund record for the deposit. No response by the 1-hour mark auto-cancels the booking with a refund record (cron).

Existing endpoints:

| Method | Path | Role |
| --- | --- | --- |
| `POST` | `/api/bookings/off-peak` | Customer |
| `PATCH` | `/api/bookings/:bookingId/off-peak-respond` | Barber (`action: ACCEPT or REJECT`, `reason` required on reject) |

The mobile app does not call these endpoints yet. Payment stays mocked.

---

## 4. Slot availability

### 4.1 Previous state (before the consolidation in 4.2)

Two separate slot calculators existed. They disagreed, which is the reason for the consolidation below. This table is kept as history.

| | `services/customer/availabilityService.js` | `services/customer/bookingDetailsService.js` |
| --- | --- | --- |
| Endpoint | `GET /api/customer/barbers/:barberId/availability` | `GET .../available-slots`, `GET .../available-dates` (used by the mobile app) |
| Step | 15 minutes | 30 minutes |
| Buffer | 15 minutes in the slot check | Not applied |
| Blocking | By status name | By status id |
| Owner leave and dynamic breaks | Honoured | Ignored |

Fix applied (2026-12): the second calculator compared a populated status object with status ids, so **existing bookings never blocked slots**. It now compares `statusId._id`. Covered by `tests/unit/availableSlotsBlocking.test.js`.

Other availability endpoints exist (`check-slot`, `suggested-slots`) but the mobile app does not call them. They accept a single `serviceId` only and are intentionally left unchanged.

### 4.2 One calculator (**Implemented**)

`services/customer/availabilityService.js` is the single source of truth. It exposes `loadAvailabilityContext` (barber, services, durations; independent of the date), `computeDayAvailability` (slots of one day) and `getBarberAvailability` (both combined, used by `/availability`). `services/customer/bookingDetailsService.js` no longer calculates anything: it keeps `fetchSalonBarbers` and thin wrappers that map the result to the response shape the app already consumes.

Behaviour changes visible to clients: slots now follow the 30-minute grid and the 15-minute buffer, slots near existing bookings change, owner leave days and dynamic breaks now hide slots, the last slots of the day can run past closing time, and error texts for a bad or past date changed (for example "Cannot check availability for past dates").

#### Slot generation rules

1. **Grid:** a regular 30-minute grid from the opening time (09:00, 09:30, 10:00, ...).
2. **Slot window:** a slot blocks `start .. start + duration + 15 min buffer`. The visible `endTime` is `start + duration`; `blockedUntil` is `start + duration + buffer`.
3. **Blocked by:** existing bookings (blocking statuses above), the owner's leave dates, the weekly break, dynamic breaks, and (for today) any start time that has already passed.
4. **Gap rule (10 minutes):** after a booking or break ends at time `T`:
   - If the distance from `T` to the next grid point is **10 minutes or less**, only the grid slot is shown (booking ends 3:55 -> next slot 4:00).
   - If it is **more than 10 minutes**, an extra slot starting exactly at `T` is shown in addition to the grid slot (booking ends 3:35 -> slots 3:35 and 4:00). If a customer takes the 3:35 slot, the 4:00 slot disappears naturally because it now overlaps.
5. Slots are generated per barber and per request. Clients must not assume a fixed number of slots or fixed times.

#### Response contract (kept compatible with the app)

`GET /api/customer/barbers/:barberId/available-slots?date=YYYY-MM-DD&serviceIds=a,b`

```json
{
  "success": true,
  "data": {
    "barberId": "...",
    "date": "2026-12-20",
    "durationMinutes": 70,
    "availableSlots": [
      {
        "startTime": "15:00",
        "endTime": "15:40",
        "blockedUntil": "15:55",
        "endsAfterClosing": false,
        "isAvailable": true
      }
    ]
  }
}
```

`GET /api/customer/barbers/:barberId/available-dates?serviceIds=a,b&days=30` keeps returning `availableDates` as an array of `YYYY-MM-DD` strings. A date is listed when it has at least one slot.

New fields are additive only. `serviceIds` continues to accept an array or a comma-separated string, with duplicates and empty entries ignored (tolerant parsing is kept).

### 4.3 Shared configuration (**Implemented**, partly adopted)

`config/bookingRules.js` holds the buffer length, slot grid size, gap threshold, closing overshoot limit, the blocking/hold status lists and the helper `isBlockingStatus`. `availabilityService` and `requestBookingService` read from it.

Still using their own copies (to be moved when those areas are reworked): `offPeakBookingService` (buffer and conflict list), `utils/cronJob.js` (queue promotion conflict list and buffer) and `barberRescheduleService` (a different, shorter conflict list that omits `COMPLETED`, `PENDING_CUSTOMER_RESCHEDULE` and hold expiry).

Booking creation will **not** require the chosen start time to be present in the slots list. It keeps its own conflict and queue logic (otherwise a slot held by another customer would produce an error instead of a queue entry). Only the rules are shared.

### 4.4 Bookings that end after closing time (**Implemented**)

A customer may book a slot that starts before closing even if the service runs past closing time.

- A start at or after closing, or before opening, is rejected.
- The overshoot is measured on the **service end** (start + service duration, without the buffer) and is capped at **60 minutes**. Beyond that the slot is not offered and the booking is rejected. A slot that never passes midnight with its buffer is required.
- A service that ends exactly at closing is not flagged, even though its buffer runs past closing.
- The slot carries `endsAfterClosing: true`. The booking is stored with `exceedsWorkingHours: true`. The flag is also sent in the `booking:new-request` socket event, in the response of `POST /api/bookings`, and in `GET /api/barber/booking-requests/:bookingId`.
- Known gap: a booking created by the queue promotion job does not carry the flag (the cron job does not run the schedule validation). To be handled in the queue phase.
- Customer tooltip: *"This slot is at the end of the barber's working day. The barber may decline this request."*
- Barber request screen: *"This booking extends beyond your working hours today. You may reject it if you prefer."*
- The barber timer is unchanged: 2 minutes, also after closing time. The barber can accept or reject as usual.

### 4.5 Faster `available-dates` (**Implemented**)

`available-dates` loads the barber and services once, then computes the days in batches of 10 in parallel (about 3 queries per day instead of about 6). A day whose schedule data is invalid is skipped and logged instead of failing the whole list. The date list still arrives in one request; choosing a date triggers a separate `available-slots` request, so the app should show a loading indicator while it runs.

### 4.6 Proposed: showing held slots (**Proposed**)

Slots held by another customer are currently omitted from the list, so the app cannot show "slot in progress" or offer to join the queue. Returning held slots flagged as unavailable and held (with the remaining seconds) would let the app offer queueing. Clients that filter on `isAvailable !== false` keep working unchanged.

---

## 5. Queue logic

### 5.1 Current behaviour (Implemented)

A customer is queued when the requested slot conflicts with an active booking or hold at creation time.

- Queue entries are keyed by barber, date and exact `startTime`. Each entry stores the customer, services, times and a position.
- A customer cannot queue twice for the same slot (they get their existing position back with `alreadyQueued: true`).
- Maximum queue size per slot is 10 (`QUEUE_FULL`).
- The barber does **not** see queue entries. Only the booking at the head of the line reaches the barber.
- **Promotion (cron, every minute):** for each waiting slot, if the barber is not on leave, the slot time has not passed, and no blocking booking overlaps the slot, the first entry in line becomes a real `PENDING_BARBER` booking with a 2-minute hold. The queue entry is marked promoted and the customer receives the socket event `queue:promoted`.
- If the barber is on leave for that date, or the slot time has passed, or the services are no longer valid, the entries expire.
- Customers can poll their entry with `GET /api/bookings/queue/:queueId`.

This already gives first-come-first-served ordering. When a barber rejects a booking, or a timer expires, the slot becomes free and the next customer in line is promoted on the next cron run (up to about one minute later).

### 5.2 Target behaviour (**Planned**, not yet scheduled)

- While one customer's request is in progress, other customers see that slot as "in progress" and can join the queue (requires section 4.6 and a client change).
- The barber sees only the head request per slot. When it is rejected or expires, the next customer's request appears automatically.
- Requests for different slots appear together on the barber's screen, each with its own timer.
- The behaviour is the same for working and non-working hours.

### 5.3 Known gaps (not yet addressed)

- Promotion can take up to a minute because it runs from the one-minute cron.
- The promotion job creates the booking without re-running the schedule validation of section 2.
- `QUEUE_FULL` is returned as a 500 by `POST /api/bookings`.

---

## 6. Barber reschedule (Implemented)

`PATCH /api/bookings/:bookingId/barber-reschedule` with the new `startTime` and `endTime`.

- Allowed from `PENDING_BARBER`, `PENDING_BARBER_APPROVAL` and `CONFIRMED`.
- Off-peak bookings cannot be rescheduled within 1 hour of the start.
- The new window is checked against active bookings. Conflict -> `NEW_SLOT_NOT_AVAILABLE` (409).
- The booking moves to `PENDING_CUSTOMER_RESCHEDULE` and stores the proposed times.
- Response window: 5 minutes for working-hours bookings, until 1 hour before the new time for off-peak bookings.

`PATCH /api/bookings/:bookingId/respond-reschedule` with `action`:

| Booking type | ACCEPT | REJECT |
| --- | --- | --- |
| Working hours | Back to `PENDING_CUSTOMER` with a 3-minute payment hold. | `CANCELLED`, no refund (nothing was paid). |
| Off-peak | `CONFIRMED` at the new time, reminder rescheduled. | `CANCELLED` and a refund record. |

The cron job cancels unanswered reschedule requests when `holdExpiresAt` passes (with a refund record for off-peak bookings).

---

## 7. Customer cancellation and refunds (Implemented)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/bookings/:bookingId/cancellation-eligibility` | Whether the booking can still be cancelled. |
| `GET` | `/api/bookings/:bookingId/calculate-refund` | Estimated refund (100% when eligible, otherwise 0%). |
| `PATCH` | `/api/bookings/:bookingId/cancel` | Cancel with a reason (1 to 500 characters). |
| `GET` | `/api/bookings/:bookingId/cancellation-details` | Details after cancellation. |
| `GET` | `/api/bookings/:bookingId/refund-status` | Refund state for the booking. |

Rules:

- Cancellable statuses in the cancel endpoint: `PENDING`, `PENDING_BARBER`, `PENDING_CUSTOMER`, `CONFIRMED`.
- Not cancellable once the appointment start time has passed.
- Within 60 minutes of the start, the stored reason is prefixed with `LATE_CANCEL:`.
- Cancelling sets the status to `CANCELLED`, stores the reason and deactivates the booking. This service does **not** create a refund record.

Known inconsistency: the eligibility and refund-estimate endpoints treat only `PENDING` and `CONFIRMED` as eligible, while the cancel endpoint also allows `PENDING_BARBER` and `PENDING_CUSTOMER`.

---

## 8. Background jobs and real-time events (Implemented)

Cron, every minute (`utils/cronJob.js`):

1. Expire `PENDING_BARBER` and `PENDING_CUSTOMER` bookings whose hold has ended -> `EXPIRED`.
2. Cancel `PENDING_BARBER_APPROVAL` bookings that reach the 1-hour mark unanswered, with a refund record when a payment exists.
3. Cancel `PENDING_CUSTOMER_RESCHEDULE` bookings whose hold has ended (refund record for off-peak).
4. Expire schedule-change requests older than 7 days.
5. Apply approved schedule changes.
6. Promote queued customers (section 5.1).

A second cron job (`jobs/inAppNotificationJob.js`, every minute) delivers due in-app notifications, including the 1-hour appointment reminder scheduled when a booking is confirmed. WhatsApp reminders run from `jobs/whatsappReminderJob.js`.

Socket events:

| Event | Room | When |
| --- | --- | --- |
| `booking:new-request` | `barber:<barberUserId>` | A new `PENDING_BARBER` booking was created. |
| `queue:promoted` | `customer:<customerId>` | A queued customer became a real booking. |

---

## 9. API reference

Base paths: `/api/bookings` (bookings) and `/api/customer` (availability and discovery). All routes require authentication.

### Customer

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/bookings` | Request a booking (working hours) or join the queue. |
| `POST` | `/api/bookings/off-peak` | Off-peak booking (**Pending**). |
| `GET` | `/api/bookings` | List my bookings. |
| `GET` | `/api/bookings/upcoming` | Upcoming bookings. |
| `GET` | `/api/bookings/past` | Past bookings. |
| `GET` | `/api/bookings/queue/:queueId` | Queue entry status. |
| `GET` | `/api/bookings/:bookingId` | Booking details. |
| `GET` | `/api/bookings/:bookingId/status` | Status and hold expiry. |
| `GET` | `/api/bookings/:bookingId/appointment-code` | Appointment code. |
| `PATCH` | `/api/bookings/:bookingId/pay` | Pay the deposit (mock) and confirm. |
| `PATCH` | `/api/bookings/:bookingId/cancel` | Cancel. |
| `PATCH` | `/api/bookings/:bookingId/respond-reschedule` | Accept or reject a barber reschedule. |
| `GET` | `/api/customer/salons/:branchId/barbers` | Barbers of a salon. |
| `GET` | `/api/customer/barbers/:barberId/available-dates` | Dates with free slots (`serviceIds`, `days`). |
| `GET` | `/api/customer/barbers/:barberId/available-slots` | Slots for a date (`date`, `serviceIds`). |
| `GET` | `/api/customer/barbers/:barberId/availability` | Detailed availability for a date. |

### Barber

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/barber/booking-requests/:bookingId` | Request details. |
| `PATCH` | `/api/bookings/:bookingId/accept` | Accept (starts the 3-minute payment hold). |
| `PATCH` | `/api/bookings/:bookingId/reject` | Reject with a reason (min. 3 characters). |
| `PATCH` | `/api/bookings/:bookingId/off-peak-respond` | Off-peak accept or reject (**Pending**). |
| `PATCH` | `/api/bookings/:bookingId/barber-reschedule` | Propose a new time. |
| `PATCH` | `/api/bookings/:bookingId/start` | Start the service (`customerPresent: true`). |
| `PATCH` | `/api/bookings/:bookingId/complete` | Complete the service. |
| `PATCH` | `/api/bookings/:bookingId/no-show` | Mark no-show. |
| `POST` | `/api/barber/break` | Start a break now (`durationMinutes`, `reason`). See section 11. |
| `GET` | `/api/barber/break/active` | The break in progress, or `null`. |

Barber errors: `BOOKING_NOT_FOUND` (404), `INVALID_STATE` (400), `TIMER_EXPIRED` (400, the booking is moved to `EXPIRED`), `CUSTOMER_NOT_PRESENT` (400).

---

## 10. Work queue (not yet documented in detail)

| Item | State |
| --- | --- |
| Slot consolidation (sections 4.2 to 4.5) | Implemented. Tests: `slotConsolidation.test.js`, `availableSlotsBlocking.test.js`, `requestBookingSchedule.test.js`. |
| Break handling changes requested by the frontend | Verified, gaps listed in section 11. Fixes Pending. |
| Off-peak repair (section 3) | Pending. Payment remains mocked. |
| Queue rework (section 5.2) | Planned, not yet scheduled. |
| Barber dashboard hourly timeline slots | Unchanged for now (separate logic in `barberDashboardService.js`). |

### Frontend impact (draft, finalised when the backend work is done)

- Do not assume a fixed slot count or fixed slot times. Render whatever `availableSlots` returns. Times can be off-grid (for example 10:35) when a booking ends in the middle of a half hour.
- Show a loading indicator while `available-dates` and `available-slots` are loading (the date list loads once, each date tap loads its slots).
- Show the closing-time tooltip when a slot has `endsAfterClosing: true`: "This slot is at the end of the barber's working day. The barber may decline this request."
- Show a warning on the barber's request screen when `exceedsWorkingHours` is true (in `booking:new-request` and in the booking-request details): "This booking extends beyond your working hours today. You may reject it if you prefer."
- Handle the new error codes from `POST /api/bookings`: `BARBER_NOT_WORKING_THIS_DAY`, `OUTSIDE_WORKING_HOURS`, `OVERLAPS_BREAK`. These use the `{ success, error: { code, message } }` envelope.
- Always check `data.queued` in the booking response before showing a confirmation.

---

## 11. Barber breaks

This section was produced by reading the code (2026-12). No behaviour was changed. Section 11.4 lists what is missing.

### 11.1 Two kinds of breaks (Implemented)

| Kind | Where it is stored | Who sets it | Scope |
| --- | --- | --- | --- |
| Weekly scheduled break | `barberSchedule.breakStart` / `breakEnd` | Owner or approved schedule request | Repeats every week on that weekday. |
| Dynamic break | `barberBreak` collection (`barberProfileId`, `breakDate`, `startTime`, `endTime`, `durationMinutes`, `reason`) | The barber, from the app | One day. Always starts at the moment the barber taps "Take break". |

### 11.2 Taking a break (Implemented)

`POST /api/barber/break` with `{ "durationMinutes": 15..60, "reason": "3..100 characters" }`.

1. Validation (Joi): `durationMinutes` is an integer of at least 15, `reason` is required.
2. The barber profile must exist (`PROFILE_NOT_FOUND`).
3. The service additionally requires the duration to be between 5 and 60 minutes (`INVALID_DURATION`). Together with the Joi rule the effective range is 15 to 60 minutes.
4. Daily budget: breaks already taken today plus the new one must not exceed `barberProfile.dailyBreakMinutes` (default 60) -> `BREAK_LIMIT_EXCEEDED`.
5. Already inside a break -> `ALREADY_ON_BREAK`.
6. The barber has a `CONFIRMED` or `IN_PROGRESS` booking running right now -> `ACTIVE_BOOKING_EXISTS`.
7. The break would pass midnight -> `BREAK_PAST_MIDNIGHT`.
8. A break record is saved: start = current Karachi time, end = start + duration, date = today. Response `201` with `_id`, `startTime`, `endTime`, `durationMinutes`, `reason`, `message`.

`GET /api/barber/break/active` returns the break covering the current time (`startTime <= now < endTime`) or `null`.

There is no stored "status" field. "On break" is derived from the clock; the break ends by itself when its end time passes.

### 11.3 What a break affects today (Implemented)

| Area | Behaviour |
| --- | --- |
| Customer slots (`available-slots`, `available-dates`) | Slots whose blocked window (service + buffer) overlaps the break are hidden. No reason is returned; the slot is simply missing. |
| Booking creation (`POST /api/bookings`) | A request overlapping a break is rejected with `BARBER_ON_BREAK` (400). |
| Barber dashboard timeline | The break appears as an event with `status: "ON_BREAK"`, `reason` and `endTime`. |
| Gap rule | The end of a break can create an extra slot at the exact end time (section 4.2). |

### 11.4 Verified gaps (not implemented)

Customer-facing (the request from the frontend):

1. **Customers cannot see that a barber is on break.** Slots are only hidden. Nothing tells the customer "Barber on break until HH:MM (reason)" at that time.
2. **`GET /api/customer/barbers/:barberId/availability-status` ignores dynamic breaks.** It reports `ON_BREAK` only for the weekly scheduled break. A barber who just tapped "Take break" shows as `AVAILABLE` or `BUSY`. It also returns no reason or end time. The mobile app does not call this endpoint at all.
3. **The salon barbers list (`GET /api/customer/salons/:branchId/barbers`) has no status.** It returns profile data and `isAvailable` only, and it excludes barbers whose `isAvailable` is false instead of marking them.
4. **No real-time update.** Starting or ending a break emits no socket event and sends no notification, so an open customer screen stays stale until it reloads.

Barber and business rules:

5. **Branch break policy is ignored.** `branch.policy.maxBreakMinutesPerDay` and `minBreakDuration` (set by the owner) are never read. The daily budget comes from `barberProfile.dailyBreakMinutes` (default 60).
6. **Existing future bookings are not checked.** Only a booking running right now blocks a break. A break can overlap a later `CONFIRMED` booking or a booking waiting for the barber, with no warning, no reschedule and no notification.
7. **Queue promotion ignores dynamic breaks.** The cron job that promotes queued customers checks owner leave and conflicts, but not breaks, so a promoted booking can land inside a break.
8. **A break cannot be ended early or cancelled**, and cannot be scheduled for later. There are only the two routes in section 9.
9. **Time-zone dependence.** The "active booking" check (`findCurrentBooking`) reads the server's local clock (`getHours`, `setHours`) while everything else uses Asia/Karachi. On a server that is not set to Pakistan time, the check looks at the wrong hour.
10. **Inconsistent messages and limits.** Joi allows 15 to 60 minutes while the error text says "between 5 and 60 minutes". `reason` is limited to 100 characters in Joi only.
11. **No automated tests** cover the break endpoint itself. Only the effect on slots is tested (`slotConsolidation.test.js`).

### 11.5 Suggested direction (**Proposed**, not decided)

- Return the day's blocked periods next to the slots, for example `blockedPeriods: [{ type: "BREAK", startTime, endTime, reason }]`, so the app can show "Barber on break (reason)" at that exact time instead of an empty gap.
- Make `availability-status` consider dynamic breaks and return `status: "ON_BREAK"`, `reason` and `endsAt`; add the same status to the salon barbers list.
- Emit a socket event when a break starts or ends so open customer screens update.
- Read the owner's branch policy for minimum duration and daily limit.
- Before accepting a break, check overlapping future bookings and either block it or notify the affected customers.
- Make queue promotion skip slots inside a break.
- Fix `findCurrentBooking` to use Karachi time.
- Add an end-break endpoint and tests for the whole flow.
