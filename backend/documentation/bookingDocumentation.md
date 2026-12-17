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
   - The service end (start + duration, **without** the buffer) is used for these three checks.
   - **Closing-time rule (updated):** a booking may start before closing and run past it by up to 60 minutes. It is rejected with `OUTSIDE_WORKING_HOURS` only when it starts before opening, starts at or after closing, or ends more than 60 minutes after closing. A booking whose service ends after closing is stored with `exceedsWorkingHours: true` (section 4.4).
6. The service (start to start + duration, without the buffer) overlaps one of the barber's dynamic breaks for the day (`BARBER_ON_BREAK`). The buffer may run into a break.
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
| `BARBER_ON_BREAK_NOW` | 409 | A break is running; `details.endTime` says when to book. |
| `BARBER_ON_LEAVE`, `OFF_PEAK_DATE_NOT_ALLOWED`, `OFF_PEAK_TOO_SOON` | see section 3 | Temporary leave and off-peak rules. |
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

**Status: Implemented** (2026-12-16, tests: `offPeak.test.js`). Payment is mocked.

### 3.1 Which flow applies

The backend decides from the barber's situation **at the moment of booking** (`services/booking/bookingFlowService.js`). The app calls the same `POST /api/bookings` in every case.

| Situation when booking | Flow |
| --- | --- |
| Barber on duty (any date, today or later) | Timer flow (section 2) |
| Before duty, after duty or on a day off | Off-peak: only the next duty day |
| Barber on temporary leave right now | Off-peak: the first day with duty time left after the leave |
| Barber on a break right now | Refused: `BARBER_ON_BREAK_NOW` (section 11) |

Temporary leave (`barberLeave`) also removes the slots inside it in both flows (`BARBER_ON_LEAVE`).

### 3.2 Steps

1. In off-peak, `available-dates` returns only the next duty date and both slot APIs carry `bookingFlow: "OFF_PEAK"`. Slots starting within 60 minutes are not offered.
2. `POST /api/bookings` saves the booking (`PENDING_BARBER_APPROVAL`) and a mock 30% payment together. If the payment cannot be saved, the booking is removed. A taken slot is `SLOT_NOT_AVAILABLE`; there is no queue.
3. The barber gets an `OFF_PEAK_REQUEST` notification and answers with the normal accept and reject routes (`/off-peak-respond` still works), at least 60 minutes before the start.
4. Accept: `CONFIRMED`, confirmation notification and 1-hour reminder.
5. Reject: `REJECTED`, slot released, refund record, customer notified.
6. No answer 60 minutes before the start: cron cancels, creates a refund record and notifies the customer.
7. Customer cancels (before or after acceptance): **no refund**. `calculate-refund` returns 0 for off-peak bookings.

Errors: `OFF_PEAK_DATE_NOT_ALLOWED` (`details.date`), `OFF_PEAK_TOO_SOON`, `BARBER_ON_LEAVE`, `BARBER_UNAVAILABLE_ON_DATE`.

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
3. **Hidden:** slots that overlap an existing booking (blocking statuses above), the owner's leave dates or the weekly break, and (for today) start times that have passed. **Listed as unavailable:** slots whose service overlaps a dynamic break (section 11.3).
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

- Cancellable statuses in the cancel endpoint: `PENDING`, `PENDING_BARBER`, `PENDING_CUSTOMER`, `PENDING_BARBER_APPROVAL`, `CONFIRMED`. A customer cancelling an off-peak booking gets no refund.
- Not cancellable once the appointment start time has passed.
- Within 60 minutes of the start, the stored reason is prefixed with `LATE_CANCEL:`.
- Cancelling sets the status to `CANCELLED`, stores the reason and deactivates the booking. This service does **not** create a refund record.

Known inconsistency (phase 8): the eligibility endpoint accepts `PENDING`, `PENDING_BARBER_APPROVAL` and `CONFIRMED`, while the cancel endpoint also allows `PENDING_BARBER` and `PENDING_CUSTOMER`.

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
| `barber:break-started`, `barber:break-ended` | see section 11 | A break starts, ends early or is cancelled. |

---

## 9. API reference

Base paths: `/api/bookings` (bookings) and `/api/customer` (availability and discovery). All routes require authentication.

### Customer

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/api/bookings` | Request a booking (working hours) or join the queue. |
| `POST` | `/api/bookings/off-peak` | Same handler as `POST /api/bookings`. |
| `POST` | `/api/customer/barbers/:barberId/break-reminder` | Notify me when the running break ends. |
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
| `PATCH` | `/api/bookings/:bookingId/off-peak-respond` | Off-peak accept or reject (same as accept and reject). |
| `PATCH` | `/api/bookings/:bookingId/barber-reschedule` | Propose a new time. |
| `PATCH` | `/api/bookings/:bookingId/start` | Start the service (`customerPresent: true`). |
| `PATCH` | `/api/bookings/:bookingId/complete` | Complete the service. |
| `PATCH` | `/api/bookings/:bookingId/no-show` | Mark no-show. |
| `POST` | `/api/barber/break` | Take a break now or book one for later today. See section 11. |
| `GET` | `/api/barber/break/today` | Today's breaks and daily limit usage. |
| `DELETE` | `/api/barber/break/:breakId` | Cancel an upcoming break (a running one is ended). |
| `GET` | `/api/barber/break/active` | The break in progress, or `null`. |
| `DELETE` | `/api/barber/break/active` | End the running break now. |

Barber errors: `BOOKING_NOT_FOUND` (404), `INVALID_STATE` (400), `TIMER_EXPIRED` (400, the booking is moved to `EXPIRED`), `CUSTOMER_NOT_PRESENT` (400).

---

## 10. Work queue (not yet documented in detail)

| Item | State |
| --- | --- |
| Slot consolidation (sections 4.2 to 4.5) | Implemented. Tests: `slotConsolidation.test.js`, `availableSlotsBlocking.test.js`, `requestBookingSchedule.test.js`. |
| Break phase (section 11) | Implemented (2026-12-16): booking checks, later-today breaks, cancel and today's list, duty checks, buffer rule, unavailable slots, owner policy validation and update fix, socket events, queue promotion check. Tests: `barberBreak.test.js`, `ownerBreakPolicy.test.js`. |
| Off-peak repair (section 3) | Implemented (2026-12-16). Tests: `offPeak.test.js`. |
| Queue rework (section 5.2) | Planned, not yet scheduled. |
| Barber dashboard hourly timeline slots | Unchanged for now (separate logic in `barberDashboardService.js`). |

### Phase plan for the rest of the booking module

Every phase follows the same steps: read the code and report gaps, agree the rules, fix, add tests, update this document, and collect the frontend changes in "Frontend impact" below. The frontend is tested once at the end.

| # | Phase | State |
| --- | --- | --- |
| 1 | Booked slots block correctly (`statusId` populate bug) | Done |
| 2 | Weekly schedule validation on booking creation | Done |
| 3 | Slot consolidation, closing-time overshoot, shared config | Done |
| 4 | Barber breaks | Done |
| 5 | Off-peak flow, break-now refusal, break reminder, temporary leave check | Done |
| 6 | Queue (held-slot visibility, promotion delay, fairness, `QUEUE_FULL` mapping, wrong socket room, flag for promoted bookings, leave check) | Next |
| 7 | Barber reschedule (shared conflict rules, timers, refunds on reject) | Pending |
| 8 | Cancellation and refunds (rules from `Trimly.md`, refund records, edge cases) | Pending |
| 9 | Payment and confirmation (mock JazzCash, deposit, hold expiry, accept / reject / no-show / complete transitions) | Pending |
| 10 | Notifications for booking events (socket, push, in-app, WhatsApp) | Pending |
| 11 | Substitute barber (rules to be agreed before any code) | Pending |
| 12 | Full-lifecycle automated tests and final frontend checklist for Zain | Pending |

### Frontend impact (draft, finalised when the backend work is done)

Testing steps, known app bugs and break-related work are in section 12. The list below is the general contract.

- Do not assume a fixed slot count or fixed slot times. Render whatever `availableSlots` returns. Times can be off-grid (for example 10:35) when a booking ends in the middle of a half hour.
- Show a loading indicator while `available-dates` and `available-slots` are loading (the date list loads once, each date tap loads its slots).
- Show the closing-time tooltip when a slot has `endsAfterClosing: true`: "This slot is at the end of the barber's working day. The barber may decline this request."
- Show a warning on the barber's request screen when `exceedsWorkingHours` is true (in `booking:new-request` and in the booking-request details): "This booking extends beyond your working hours today. You may reject it if you prefer."
- Handle the new error codes from `POST /api/bookings`: `BARBER_NOT_WORKING_THIS_DAY`, `OUTSIDE_WORKING_HOURS`, `OVERLAPS_BREAK`. These use the `{ success, error: { code, message } }` envelope.
- Always check `data.queued` in the booking response before showing a confirmation.
- Breaks (section 11): render `isAvailable: false` slots greyed with their `message`; show an "On break" badge from `currentBreak` and from `availability-status`; reload on `barber:break-started` and `barber:break-ended`.

---

## 11. Barber breaks

Implemented on 2026-12-16 (tests: `tests/unit/barberBreak.test.js`).

### 11.1 Two kinds of breaks

| Kind | Where it is stored | Who sets it | Scope |
| --- | --- | --- | --- |
| Weekly scheduled break | `barberSchedule.breakStart` / `breakEnd` | Owner or approved schedule request | Repeats every week on that weekday. |
| Dynamic break | `barberBreak` collection (`barberProfileId`, `breakDate`, `startTime`, `endTime`, `durationMinutes`, `reason`) | The barber, from the app | One day (today). Starts now or at a later time. |

There is no stored "status". "On break" is derived from the clock; a break ends by itself when its end time passes, or earlier through the end-break endpoint.

### 11.2 Taking a break (`POST /api/barber/break`)

Salon policy (`PUT /api/owner/salon/:branchId/policy`): the daily limit has no upper bound. `minBreakDuration` may not exceed 60 (the longest single break) or the daily limit; otherwise the create or update is refused with `INVALID_BREAK_POLICY` (400). The update endpoint always failed before 2026-12-16 because its repository function was missing.

Body: `{ "durationMinutes": 15..60, "reason": "3..100 characters", "startTime": "HH:MM" (optional) }`. Without `startTime` the break starts now. Checks, in order:

1. Barber profile exists (`PROFILE_NOT_FOUND`).
2. Duration is between the salon's `policy.minBreakDuration` (default 15) and 60 (`INVALID_DURATION`).
3. `startTime` is not in the past (`BREAK_IN_PAST`).
4. Daily limit: all of today's breaks, including upcoming ones, plus this one must not exceed `policy.maxBreakMinutesPerDay` (fallback: the barber's `dailyBreakMinutes`, default 60) (`BREAK_LIMIT_EXCEEDED`). Minutes are reserved when the break is booked.
5. The break ends before midnight (`BREAK_PAST_MIDNIGHT`).
6. No overlap with another break (`ALREADY_ON_BREAK` when one is running and the new one starts now, otherwise `BREAK_OVERLAP`).
7. The barber is available and not on leave (`BARBER_UNAVAILABLE`), today is a working day (`NOT_WORKING_TODAY`) and the break is inside duty hours (`OUTSIDE_WORKING_HOURS`).
8. A break from now needs every started booking to be finished: an `IN_PROGRESS` booking, a `CONFIRMED` booking whose start time has passed, or a running request refuses it (`ACTIVE_BOOKING_EXISTS`). The barber completes or marks no-show first. `COMPLETED` bookings never block, even while their buffer is running.
9. The break does not overlap the service time of a blocking booking (`BREAK_CONFLICTS_WITH_BOOKING`, 409). The buffer is ignored: a break may start the moment a service ends.

Other routes:

- `GET /api/barber/break/active`: the running break or `null`.
- `GET /api/barber/break/today`: `{ limitMinutes, usedMinutes, breaks: [{ _id, startTime, endTime, durationMinutes, reason, status: "ACTIVE" | "UPCOMING" | "ENDED" }] }`.
- `DELETE /api/barber/break/active`: ends the running break; only the minutes used stay counted.
- `DELETE /api/barber/break/:breakId`: cancels an upcoming break and returns all its minutes (`BREAK_NOT_FOUND`, `BREAK_ALREADY_ENDED`).

### 11.3 What a break affects

| Area | Behaviour |
| --- | --- |
| `available-slots`, `availability` | A slot whose service overlaps a dynamic break is listed with `isAvailable: false`, `unavailableReason: "BARBER_ON_BREAK"`, a ready `message` and `break: { startTime, endTime, reason }`. A service ending exactly at the break start is bookable. `blockedPeriods` lists all breaks. |
| `available-dates`, `check-slot`, `suggested-slots` | Count or offer bookable slots only. |
| `availability-status` | `ON_BREAK` with `reason` and `endsAt` while a break is running. |
| Salon barbers list | `currentBreak` for a running break, otherwise `null`. |
| `POST /api/bookings` | Rejected with `BARBER_ON_BREAK` when the service overlaps a break. |
| Queue promotion (cron) | Not promoted when the service overlaps a break. The customer is not informed yet (queue phase). |
| Barber dashboard timeline | Shows breaks as `ON_BREAK` (unchanged). |

### 11.3a While a break is running

- Every new booking for that barber, for any slot or date, is refused with `BARBER_ON_BREAK_NOW` (409): "Barber is on break. Please book after HH:MM." Queued customers are not promoted meanwhile.
- A break booked for later changes nothing until it starts; only its own slots are unavailable.
- In the app the barber is still listed, marked "on break", and cannot be opened.
- `POST /api/customer/barbers/:barberId/break-reminder` saves one `BREAK_OVER` notification per customer and break, sent when the break ends (at once when ended early). Response `201`: `{ endTime, alreadySet }`. Error `NOT_ON_BREAK` (409). For this type the notification's `bookingId` holds the break id and `data.barberProfileId` identifies the barber.

### 11.4 Real-time events (Socket.IO)

Both events are broadcast to every connected, authenticated client; the app filters by `barberProfileId` or `branchId`. `break-started` is also sent when a later break is booked (check `startTime`).

| Event | Payload |
| --- | --- |
| `barber:break-started` | `breakId`, `barberProfileId`, `barberUserId`, `branchId`, `startTime`, `endTime`, `reason` |
| `barber:break-ended` | `breakId`, `barberProfileId`, `barberUserId`, `branchId` (early end or cancellation) |

A break that simply runs out sends no event; the app already knows `endTime` and should switch back by itself. A failed broadcast never fails the break. Socket delivery itself is not covered by the automated tests.

### 11.5 Also fixed

`findCurrentBooking` now reads today's date and time in Asia/Karachi instead of the server's clock.

### 11.6 Known limits

- Breaks can only be booked for today.
- Existing bookings are never moved or cancelled by a break; the break is refused instead.
- Barber reschedule does not check breaks or temporary leave yet (reschedule phase).
- Queue promotion does not check temporary leave, and the timer flow does not refuse a start time that has already passed today (queue phase).
- The weekly scheduled break is on hold pending a team decision. It is unchanged: its slots are still hidden, the buffer still counts against it, and it does not use the daily limit.
- The socket events are broadcast to everyone for now.

---

## 12. Frontend checklist for Zain (updated after every phase)

Tested once, after all backend phases are done.

### 12.1 How to test on the app

| # | Steps | Expected |
| --- | --- | --- |
| 1 | As a customer, book a slot, then open the same barber, date and services again. | The booked time is no longer offered. |
| 2 | Pick a long service near closing time. | Slots may end up to 60 minutes after closing, never more. |
| 3 | Barber dashboard: "Take a break", 20 minutes, with a reason. | Break starts now and appears on today's timeline. |
| 4 | While that break runs, open the barber's slots as a customer. | Times overlapping the break cannot be booked. |
| 5 | Try a break that would cover a confirmed booking or a pending request. | Refused with a booking-conflict message. |
| 6 | Try a break while a service is not completed, then complete it and retry. | Refused, then allowed. |
| 7 | Take breaks until the daily limit is used up. | The next break is refused. |
| 8 | Next day, open the break screen again. | The full limit is available; unused minutes do not carry over. |
| 9 | Try a break on a day off or after duty hours. | Refused. |
| 10 | After duty hours, open a barber. | Only the next duty date is offered. |
| 11 | Book that slot. | Booking is paid at once and waits for the barber; the barber can accept or reject it. |
| 12 | Cancel that booking as the customer. | Cancelled, no refund. |
| 13 | Barber takes a temporary leave for two hours. | Those slots disappear. |
| 14 | While a break runs, try to book that barber. | Refused with "book after HH:MM". |
| 15 | Open recommended barbers while one is on a break and one on leave (after 12.3 is built). | Three headings: Available, On break, On leave. A favourite on leave is still listed. |
| 16 | Open a barber whose weekly schedule has a day off. | That date is not offered. |
| 17 | Select two services and open the slots. | Slot length covers both services; prices and durations are added up. |
| 18 | Open today's slots in the afternoon. | Times that have passed are not listed. |
| 19 | Two customers pick the same slot. | The second is told they joined the queue, not that the booking was made. |

Booking a later break, cancelling, ending early and the greyed break slots need the work in 12.3 first. Once built, test: a later break appears to customers immediately; cancelling it returns the minutes; a 30-minute service ending at the break start is bookable while a 45-minute one is greyed with the reason.

The owner break limit has no app screen yet. It is covered by `ownerBreakPolicy.test.js`.

### 12.2 Booking bugs found in the app, with fixes

| Bug | Where | Fix |
| --- | --- | --- |
| The 10-minute chip is always rejected (minimum is 15). | `components/Barber/BreakModal.js` | Remove the chip. |
| No way to enter a custom duration such as 33 minutes. | `BreakModal.js` | Add a numeric input (15 to 60). |
| Booking errors show a generic text because the app reads `data.message`. | `BookingReviewScreen.js`, `BookingDetailsScreen.js` | Read `data.error.message` first, then `data.message`. |
| Every 409 shows "no longer available", hiding reasons such as a break or leave. | `BookingReviewScreen.js` | Show the server message. |
| The booking screen does not say that an off-peak deposit is paid immediately and not refunded on cancel. | `BookingReviewScreen.js` | Show this before the customer confirms when `bookingFlow` is `OFF_PEAK`. |
| An off-peak request has no Accept or Reject on this screen: it checks only `PENDING_BARBER`. | `BookingRequestDetailsScreen.js` | Treat `PENDING_BARBER_APPROVAL` as pending too (no countdown). |
| An off-peak booking shows no waiting text and no status refresh: both skip `PENDING_BARBER_APPROVAL`. | `BookingScreen.js` | Include that status. |

### 12.3 New work in the app

| Item | Depends on backend |
| --- | --- |
| "End break" button (`DELETE /api/barber/break/active`). | Ready |
| "On break" badge from `currentBreak` in the barber list. | Ready |
| Listen to `barber:break-started` / `barber:break-ended` and reload slots. | Ready |
| Show slots with `isAvailable: false` greyed, with their `message`. `BookingDetailsScreen.js` currently removes them. | Ready |
| Barber: pick a start time when taking a break (`startTime`). | Ready |
| Barber: list today's breaks with remaining minutes, and cancel an upcoming one. | Ready |
| Owner: screen to change the break limit (`PUT /api/owner/salon/:branchId/policy`). | Ready |
| Show the server message for break errors: `BREAK_CONFLICTS_WITH_BOOKING`, `ACTIVE_BOOKING_EXISTS`, `BREAK_LIMIT_EXCEEDED`, `BREAK_OVERLAP`, `BREAK_IN_PAST`, `NOT_WORKING_TODAY`, `OUTSIDE_WORKING_HOURS`, `BARBER_UNAVAILABLE`. | Ready |
| Loading indicator while available dates and slots load. Check the existing one covers both. | Ready |
| Closing-time tooltip for slots with `endsAfterClosing: true`. | Ready |
| Warning on the barber request screen when `exceedsWorkingHours` is true. | Ready |
| Barber card: "On break (reason), back at HH:MM" from `currentBreak`; do not open the barber while it is set. | Ready |
| "Set a reminder" button on that card (`break-reminder`). | Ready |
| Recommended barbers screen with the headings in section 13 (the app does not call the recommendation endpoints yet). | Ready |
| Customer "Cancel booking" button (`PATCH /api/bookings/:bookingId/cancel`). The app has none, so test 12 needs it. | Ready |
| Customer accept or reject of a barber reschedule (`respond-reschedule`). The app has none. | Backend exists, to be reviewed in phase 7 |
| Handle notification types `OFF_PEAK_REQUEST`, `OFF_PEAK_REJECTED`, `OFF_PEAK_CANCELLED`, `BREAK_OVER` on tap. `BREAK_OVER` must not open a booking. | Ready |
| Handle `OFF_PEAK_DATE_NOT_ALLOWED`, `OFF_PEAK_TOO_SOON`, `BARBER_ON_LEAVE`, `BARBER_ON_BREAK_NOW`. | Ready |

## 13. Barber recommendations by availability (Implemented)

Applies to `GET /api/customer/me/recommended-barbers` and `GET /api/customer/me/recommendations`. The ranking rules and scores are unchanged; barbers are only split by what the customer can do now.

| Group (screen order) | Who is in it | Card behaviour |
| --- | --- | --- |
| `available` | Everyone else, including barbers who are off duty. | Open. If `bookingFlow` is `OFF_PEAK`, say that the barber will confirm later. |
| `onBreak` | A break is running right now. A later break does not count until it starts. | Not tappable. Show "back at `backAt`" and the reminder button. |
| `onLeave` | Temporary leave covering the current time, salon-marked unavailability, or `isAvailable: false`. | Show the return date or time. Tappable only when `isBookable` is true. |

- **Response:** recommended-barbers returns `groups` next to `recommendations`; recommendations returns `barberGroups` next to `barbers`. The flat list holds the same barbers in group order.
- **Limit:** `limit` applies to each group, so the flat list can hold up to three times `limit`. A favourite on leave is never pushed out by available barbers.
- **Empty groups:** the app hides the heading.
- **`availability` on each barber:** `status` and `isBookable`; `backOn` and `backAt` for break and leave; `reason` for a break (leave reasons are private and not sent); `bookingFlow` and `offPeakDate` when the barber can be booked.
- **No return date:** `backOn` is null when the salon switched the barber off.
- **Reminder:** use `barberId` with `POST /api/customer/barbers/:barberId/break-reminder`.
- **Code:** `services/customer/barberGroupingService.js`; tests in `tests/unit/recommendationAvailability.test.js`.
- **Not covered:** salon and service recommendations ignore barber availability. Salons still awaiting approval (`PENDING`) are still recommended; to be confirmed with Muzammil.
