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
| Deposit | 30% of the total price, rounded to 2 decimals (`calculateDeposit` in `config/bookingRules.js`). |
| Barber accept timer | 2 minutes (`PENDING_BARBER`). |
| Customer payment timer | 3 minutes (`PENDING_CUSTOMER`). |
| Cleanup buffer | 15 minutes added after every booking. |
| Booking `endTime` | `startTime + sum(service durations) + 15 min buffer`. The stored `endTime` therefore **includes** the buffer. |
| Multiple services | A booking accepts one or more `serviceIds`. Durations and prices are summed. A snapshot (name, price, duration) is stored on the booking. |
| Payments | Mock only (JazzCash/Easypaisa are not integrated, planned for FYP-2). The pay endpoint confirms the booking **and writes a deposit payment record** (section 7A). |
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

This blocking list is shared through `config/bookingRules.js`; `offPeakBookingService` still keeps its own copy.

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
Customer: PATCH /:id/pay      -> CONFIRMED + appointment code + deposit payment record + notifications
          (no payment in 3 min) -> EXPIRED by cron
        |
Barber:  PATCH /:id/start     -> IN_PROGRESS   (customerPresent = true, and the appointment time has arrived)
         PATCH /:id/complete  -> COMPLETED     (barber confirms customerPaid for the rest; loyalty only when paid: +1 point per 100 PKR, +20 on every 5th visit; once per booking)
         PATCH /:id/no-show   -> NO_SHOW       (only from CONFIRMED, 10 minutes after the start time; the deposit is forfeited)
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
7. Refused first: a start time that has passed (`START_TIME_PASSED`) and a customer who already has a booking or queue entry (`CUSTOMER_HAS_ACTIVE_BOOKING`). Then the conflict check: if only requests still in progress overlap, the customer joins the **queue**; if a booked time overlaps, `SLOT_NOT_AVAILABLE` (section 5).
8. The booking is created as `PENDING_BARBER` with a 2-minute `holdExpiresAt`. Requests for one barber are handled one at a time.

### Error codes returned by `POST /api/bookings`

| Code / message | HTTP | Meaning |
| --- | --- | --- |
| `BARBER_NOT_FOUND` | 404 | Invalid or unknown barber. |
| `INVALID_SERVICES` | 400 | Empty, duplicated, invalid or foreign service ids. |
| `INVALID_START_TIME`, `INVALID_DATE`, `INVALID_BOOKING_DURATION` | 400 | Malformed input. |
| `BARBER_UNAVAILABLE_ON_DATE` | 400 | Owner marked the barber unavailable on that date. |
| `BARBER_ON_BREAK` | 400 | Overlaps a dynamic break. |
| `BARBER_ON_BREAK_NOW` | 409 | A break is running; `details.endTime` says when to book. |
| `CUSTOMER_HAS_ACTIVE_BOOKING` | 409 | One booking or queue entry at a time (section 5.3). |
| `START_TIME_PASSED` | 400 | The chosen time is already over. |
| `QUEUE_FULL` | 409 | 10 customers are already waiting. |
| `BARBER_ON_LEAVE`, `OFF_PEAK_DATE_NOT_ALLOWED`, `OFF_PEAK_TOO_SOON` | see section 3 | Temporary leave and off-peak rules. |
| `BARBER_NOT_WORKING_THIS_DAY` | 400 | No working schedule that day. |
| `OUTSIDE_WORKING_HOURS` | 400 | Outside the weekly working hours. |
| `OVERLAPS_BREAK` | 409 | Overlaps the scheduled weekly break. |
| `SLOT_NOT_AVAILABLE` | 409 | Slot already taken. |
| `PENDING_STATUS_NOT_FOUND` | 500 | Statuses are not seeded. |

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
7. Customer cancels (before or after acceptance): the paid deposit is **forfeited**, whenever it happens (section 7). `calculate-refund` returns 0 and the amount lost.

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
3. **Hidden:** slots that overlap a booked time, the owner's leave dates or the weekly break, and (for today) start times that have passed. **Listed as unavailable:** slots whose service overlaps a dynamic break (section 11.3) and slots held by a request in progress (section 4.6).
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

Still using their own copy (to be moved when that area is reworked): `offPeakBookingService` (buffer and conflict list). `barberRescheduleService` already uses `isBlockingStatus`.

Booking creation will **not** require the chosen start time to be present in the slots list. It keeps its own conflict and queue logic (otherwise a slot held by another customer would produce an error instead of a queue entry). Only the rules are shared.

### 4.4 Bookings that end after closing time (**Implemented**)

A customer may book a slot that starts before closing even if the service runs past closing time.

- A start at or after closing, or before opening, is rejected.
- The overshoot is measured on the **service end** (start + service duration, without the buffer) and is capped at **60 minutes**. Beyond that the slot is not offered and the booking is rejected. A slot that never passes midnight with its buffer is required.
- A service that ends exactly at closing is not flagged, even though its buffer runs past closing.
- The slot carries `endsAfterClosing: true`. The booking is stored with `exceedsWorkingHours: true`. The flag is also sent in the `booking:new-request` socket event, in the response of `POST /api/bookings`, and in `GET /api/barber/booking-requests/:bookingId`.
- A booking created from the queue carries the flag too.
- Customer tooltip: *"This slot is at the end of the barber's working day. The barber may decline this request."*
- Barber request screen: *"This booking extends beyond your working hours today. You may reject it if you prefer."*
- The barber timer is unchanged: 2 minutes, also after closing time. The barber can accept or reject as usual.

### 4.5 Faster `available-dates` (**Implemented**)

`available-dates` loads the barber and services once, then computes the days in batches of 10 in parallel (about 3 queries per day instead of about 6). A day whose schedule data is invalid is skipped and logged instead of failing the whole list. The date list still arrives in one request; choosing a date triggers a separate `available-slots` request, so the app should show a loading indicator while it runs.

### 4.6 Slots in progress (**Implemented**)

A slot held only by a request in progress is listed with `isAvailable: false`, `unavailableReason: "SLOT_IN_PROGRESS"`, `canJoinQueue: true` and a `message`. Sending the normal booking request for it joins the queue. Off-peak has no such slots.

---

## 5. Queue logic (Implemented, 2026-12-17)

Tests: `bookingQueue.test.js`. Code: `services/booking/queuePromotionService.js`, `queueService.js`, `customerLimitService.js`.

### 5.1 Flow

```
C1 requests 09:00            -> PENDING_BARBER, slot "in progress", barber has 2 minutes
C2 picks the same time       -> "already in progress, join queue" -> queue #1
Barber rejects / no answer   -> C1 notified; C2 becomes a request at once (new 2 minutes)
                                barber: new request; C2: "moved from the queue to barber approval"
Barber accepts               -> C1 has 3 minutes to pay; the queue keeps waiting
C1 pays                      -> queue closed: "slot already booked, select another slot or barber"
C1 does not pay              -> slot released, next in queue goes to the barber
```

### 5.2 Rules

- The barber only ever sees one request for a time, never the queue.
- Only a request in progress (`PENDING_BARBER`, `PENDING_CUSTOMER`) can be queued for. A booked time is refused with `SLOT_NOT_AVAILABLE`.
- Overlapping times count as the same slot: a queued customer is promoted when the requested window is free. Order is first come, first served; at most 10 per window.
- Off-peak has no queue.
- A break (running, or covering the slot) makes the queue wait. A request already on the barber screen keeps its timer and can still be accepted or rejected; no new request reaches the barber during a break.
- The entry is removed, with a notification, when the slot time passes, the barber goes off duty or on leave, or a service is no longer offered.
- The customer can leave the queue.
- A start time that has passed is refused (`START_TIME_PASSED`).

### Keeping the customer's selection

Whenever a queue entry or request ends without an appointment, the backend returns `rebook: { salonId, barberId, date, serviceIds }` so the app can reopen the slot screen with the same selection. It is in the response of leaving the queue, in `GET /api/bookings/queue` and `/queue/:queueId`, and in `data.rebook` of the rejected, timeout, cancelled, slot-taken and removed-from-queue notifications.

The response of `PATCH /api/bookings/:bookingId/cancel` carries the same `rebook` object, so the app can reopen the slot screen after a cancel too (phase 8).

### One service at a time

A barber cannot start a service while another of their bookings is `IN_PROGRESS` (`ANOTHER_SERVICE_IN_PROGRESS`, 409), even if the next appointment time has arrived.

### 5.3 One booking per customer

A customer may hold one booking **or** queue entry at a time, with any barber, in both flows. A second request is refused with `CUSTOMER_HAS_ACTIVE_BOOKING` (`details.bookingId` or `details.queueId`). The block ends when the booking is completed, cancelled, rejected, expired or marked no-show, or automatically 2 hours after the service end if the barber never completes it (the booking status itself is not changed).

### 5.4 Timing and limits

- Reject, cancel and late accept or payment move the queue immediately. Timers that simply run out are picked up by a job every 10 seconds, and by any new request for that barber.
- Simultaneous requests are serialised in memory, which holds for a single server process. More than one instance would need a database lock.

---

## 6. Barber reschedule (Implemented)

A barber can ask a customer to move a paid appointment to another time, on the same day or any other date. A working-hours customer answers within 5 minutes; an off-peak customer can answer until 1 hour before the current appointment.

The route is `PATCH /api/bookings/:bookingId/barber-reschedule` with `{ "newDate": "YYYY-MM-DD", "newStartTime": "HH:MM", "reason": "..." }`. `newDate` is optional (default: the same day). **`reason` is required** (3 to 500 characters): it is stored on the booking (`rescheduleReason`, cleared when the customer answers), returned in the response and shown to the customer in the `RESCHEDULE_REQUESTED` notification (`data.reason`). Without it the route answers `400 VALIDATION_ERROR`. The server calculates the end time: the appointment keeps its length, buffer included. The app must **not** send an end time.

**Rules for the barber's request**

- Only a `CONFIRMED` (paid) appointment can be moved. A request that is not accepted yet is simply rejected by the barber.
- Not allowed when the appointment starts in less than 1 hour (less than 65 minutes for an off-peak booking, so the customer always has at least 5 minutes to answer). The new time must be at least 1 hour from now and different from the current one.
- The new time follows the same rules as a new booking: working day and hours (closing overshoot of up to 60 minutes), one-off breaks, temporary leave, owner-set unavailability and other bookings. The weekly scheduled break (`breakStart` / `breakEnd` of the schedule) is **not** checked here: it is on hold pending a team decision.
- The booking moves to `PENDING_CUSTOMER_RESCHEDULE`. The proposed date, start and end are stored in `rescheduleProposedDate`, `rescheduleProposedStartTime` and `rescheduleProposedEndTime`; `startTime` and `bookingDate` do not change yet.
- **Both times are held** until the customer answers or the time to answer ends: the old one (status blocks) and the new one (other customers get `SLOT_NOT_AVAILABLE` and the slot is shown as booked).
- The customer is notified (`RESCHEDULE_REQUESTED`).

Errors (envelope `error.code`): `BOOKING_NOT_FOUND` 404, `INVALID_STATE` 409, `TOO_LATE_TO_RESCHEDULE`, `NEW_TIME_TOO_SOON`, `NEW_TIME_SAME_AS_CURRENT`, `INVALID_DATE`, `INVALID_START_TIME`, `INVALID_BOOKING_DURATION` (400), `BARBER_NOT_WORKING_THIS_DAY`, `OUTSIDE_WORKING_HOURS`, `BARBER_ON_BREAK`, `BARBER_ON_LEAVE`, `BARBER_UNAVAILABLE_ON_DATE`, `NEW_SLOT_NOT_AVAILABLE` (409).

**Customer answer:** `PATCH /api/bookings/:bookingId/respond-reschedule` with `{ "action": "ACCEPT" | "REJECT" }`.

| Answer | Result |
| --- | --- |
| `ACCEPT` | The appointment is `CONFIRMED` at the new date and time. No new payment: the deposit already paid carries over. The 1-hour reminder moves to the new time, the old time is freed (queue advances) and the barber is notified (`RESCHEDULE_ACCEPTED`). The new time is checked again first: if it is no longer possible the customer gets `RESCHEDULE_SLOT_UNAVAILABLE` (409), the appointment stays as it was and both sides are notified (`RESCHEDULE_FAILED`). |
| `REJECT` | The appointment is `CANCELLED` and the **whole deposit is refunded** (refund record), because the barber asked for the change. This applies to working-hours and off-peak bookings alike. The barber is notified (`RESCHEDULE_REJECTED`). |
| No answer | The appointment **stays as it was** (`CONFIRMED`, old time) once the time to answer ends: 5 minutes for a working-hours booking, 1 hour before the current appointment for an off-peak booking. Both sides are notified (`RESCHEDULE_EXPIRED`). Answering late returns `RESCHEDULE_REQUEST_EXPIRED` (400). |

The cron job checks for unanswered requests every 10 seconds.

Notes:

- A refund needs a payment record. Since phase 9 the timer flow writes it when the customer pays; the backfill (`ensureDepositPayment`) remains only for bookings paid before that.
- If the barber proposes again after an expired request, the customer's earlier `RESCHEDULE_REQUESTED` notification is replaced, not duplicated.
- `holdExpiresAt` (and `expiresAt` in the notification) is the deadline to answer: 5 minutes ahead, or hours ahead for an off-peak booking. The app should show a countdown or the deadline from it, not a fixed 5 minutes.
- The owner can cancel a paid booking (full refund) and substitute the barber (section 7B). The owner cannot propose a new time; only the barber can reschedule.

---

## 7. Customer cancellation and the deposit (Implemented, phase 8)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/bookings/:bookingId/cancellation-eligibility` | Whether the booking can be cancelled now, and what it would cost. |
| `GET` | `/api/bookings/:bookingId/calculate-refund` | What the customer would get back and what would be forfeited. |
| `PATCH` | `/api/bookings/:bookingId/cancel` | Cancel with a reason (1 to 500 characters). |
| `GET` | `/api/bookings/:bookingId/cancellation-details` | Details after cancellation, including whether the deposit was forfeited. |
| `GET` | `/api/bookings/:bookingId/refund-status` | Refund state for the booking. |

All three decisions (eligibility, estimate, cancel) come from one function (`cancellationPolicy.js`), so they cannot disagree.

### 7.1 Rules

| Situation | Result |
| --- | --- |
| Deposit **not paid yet** (`PENDING_BARBER`, `PENDING_CUSTOMER`) | Cancel is allowed. Nothing is charged, nothing is forfeited. The slot is released. |
| Deposit **paid** (`CONFIRMED`, or an off-peak booking in `PENDING_BARBER_APPROVAL`) | Cancel is allowed until the appointment starts. The **whole deposit is forfeited**, however early the customer cancels. No refund record is created. |
| Deposit paid, but **the salon changed the barber** (section 7B), cancelled **more than 60 minutes** before the start | The **whole deposit is refunded** (a `Refund` record, status `PENDING`). Normal cancel, not a late cancel. |
| 60 minutes or less before the start | The stored reason gets the prefix `LATE_CANCEL:`, which feeds the no-show risk score. Earlier cancels are normal cancels (the deposit is still forfeited if it was paid). |
| `PENDING_CUSTOMER_RESCHEDULE` | **Cannot be cancelled** (`RESCHEDULE_PENDING`). The customer answers the barber's new time first; rejecting it cancels the booking and refunds the whole deposit (section 6). |
| After the start time | Refused (`ALREADY_STARTED`). |
| Already `CANCELLED` or `COMPLETED` | Refused (`ALREADY_CANCELLED`, `ALREADY_COMPLETED`). |
| Any other status | Refused (`INVALID_STATE`). |

Who can end a paid booking, and what happens to the deposit:

| Who and when | Deposit |
| --- | --- |
| Customer cancels (paid) | Forfeited |
| Customer cancels (paid) after the salon changed the barber, more than 60 minutes before the start | Refunded in full |
| Salon owner cancels a paid booking (no substitute found) | Refunded in full |
| Nobody assigned a substitute 2 hours before the start (cron) | Refunded in full |
| Barber rejects during the 2-minute window | Nothing was paid |
| Barber rejects an off-peak booking | Refunded |
| Barber does not answer an off-peak booking by 1 hour before the start (cron) | Refunded |
| Customer rejects a barber's reschedule | Refunded |
| Customer does not pay within 3 minutes of the barber accepting | Nothing was paid; the request ends and the next in the queue moves up |
| Barber after payment | Cannot cancel or reject, only reschedule (section 6) |

The customer cannot reschedule. They talk to the barber in the chat; the barber reschedules, or the customer cancels (losing the deposit) and books again.

### 7.2 What cancel does

1. Sets `CANCELLED`, stores the reason (with `LATE_CANCEL:` when late) and deactivates the booking.
2. If the deposit was paid, marks the booking's **payment record** as forfeited (`forfeitedAt`, `forfeitReason`: "Customer cancelled" or "Customer cancelled late"). The payment stays a `SUCCESS` payment; no refund record is written. Timer-flow deposits have no payment record yet, so a mock one is written first (the same helper the reschedule reject uses). Phase 9 will write it at pay time.
3. Moves the queue on for that barber.

Response (`data`): `bookingId`, `appointmentCode`, `status`, `cancelReason`, `isLateCancel`, `depositForfeited`, `forfeitedAmount`, `rebook: { salonId, barberId, date, serviceIds }`, `message`.

Refusals use `{ success: false, message, error: { code, message } }` with status 409: `ALREADY_CANCELLED`, `ALREADY_COMPLETED`, `RESCHEDULE_PENDING`, `ALREADY_STARTED`, `INVALID_STATE`. A missing or empty reason is 400; an unknown booking is 404.

### 7.3 Other endpoints

- `cancellation-eligibility` returns `eligible`, `code` (why not), `reason`, `depositPaid`, `forfeitsDeposit`, `isLateCancel`.
- `calculate-refund` returns `refundPercentage: 0`, `estimatedRefundAmount: 0`, `forfeitedAmount` (the deposit when it is paid, otherwise 0), `isLateCancel`, `depositPaid`, `reason`. Show the warning before the customer confirms.
- `cancellation-details` has `payment.depositForfeited` and `payment.forfeitReason`.
- `refund-status` now reads the real refund records (it used to look in the wrong collection and never found one). Values: `NOT_APPLICABLE` (not cancelled), `PENDING` / `PROCESSED` (a refund exists), `NOT_REFUNDABLE` (deposit forfeited, with `forfeitedAmount`), `NOT_INITIATED`.

Not covered by this phase: reasons for barber and owner actions in the notifications (phase 10), owner-side cancel (no route exists), refunds paid out by a real gateway (the gateway is a mock until FYP-2).

---

## 7A. Payment, start, completion and no-show (Implemented, phase 9)

### 7A.1 Paying the deposit (`PATCH /api/bookings/:bookingId/pay`)

- Only for a booking waiting for payment (`PENDING_CUSTOMER`) inside its 3-minute hold. The body is optional: `{ "paymentMethod": "JAZZCASH" | "EASYPAISA" }` (default `JAZZCASH`). The current app sends nothing, which still works.
- One step confirms the booking (`CONFIRMED`, appointment code) **and writes the deposit payment**: a `Payment` with `kind: "DEPOSIT"`, status `SUCCESS`, gateway, `transactionId` (`MOCK-...`) and the deposit amount. The gateway is a stand-in (`paymentGatewayService.js`); the real JazzCash / Easypaisa sandbox (FYP-2) only has to replace that file.
- If the payment record cannot be saved the booking goes back to `PENDING_CUSTOMER` with its old timer, so the customer can try again.
- **Safe to repeat:** asking again for a booking that is already `CONFIRMED` returns success with the same appointment code, `alreadyPaid: true` and no second payment, so a double tap or a retry after a lost response does no harm.
- Response (`data`): `bookingId`, `status`, `appointmentCode`, `paymentId`, `transactionId`, `paymentMethod`, `amountPaid`, `message`, and `alreadyPaid` when repeated.
- Errors (envelope `{ success: false, message, error: { code, message } }`): `BOOKING_NOT_FOUND` 404, `INVALID_STATE` 409 (not waiting for payment), `TIMER_EXPIRED` 409 (the booking becomes `EXPIRED` and the queue moves on). The top-level `message` is unchanged, so screens that read only `message` still work.

### 7A.2 Starting a service (`PATCH /api/bookings/:bookingId/start`)

- Needs `CONFIRMED`, `customerPresent: true` and **the appointment start time to have arrived**. Earlier: `409 TOO_EARLY_TO_START` with `details.startsAt`.
- There is no upper limit: a late customer can still be started until the booking is marked a no-show.
- Still one service at a time per barber (`ANOTHER_SERVICE_IN_PROGRESS`).
- The response includes `totalAmount`, `depositAmount` and `remainingAmount` (total minus deposit), so the in-progress screen can show what is left to collect. `remainingAmount` is also in the barber's booking-request details.

### 7A.3 Completing a service (`PATCH /api/bookings/:bookingId/complete`)

- Body `{ "customerPaid": true | false }` is **required** (`400` without it): the barber confirms whether the customer paid the remaining amount in cash.

| `customerPaid` | What happens |
| --- | --- |
| `true` | Booking `COMPLETED`, `remainingPaid: true`. A `Payment` with `kind: "REMAINING"`, gateway `CASH` and the remaining amount is recorded. Loyalty points are awarded (once per booking). |
| `false` | Booking is still `COMPLETED` (the barber must not stay stuck "in progress"), with `remainingPaid: false` and the unpaid `remainingAmount` kept on the booking for the owner. No cash record and **no loyalty points**. |

- Response: `status`, `completedAt`, `remainingAmount`, `remainingPaid`, `pointsAwarded`, `message`.
- Asking again is safe: the first answer stands (a retry that says "paid" does not turn an unpaid visit into a paid one) and there is never a second cash record or points entry. Visits completed before phase 9 count as paid.
- `PAYMENT_CONFIRMATION_REQUIRED` (400) is returned by the service when no answer is given; the route validation normally catches it first.

### 7A.4 Marking a no-show (`PATCH /api/bookings/:bookingId/no-show`)

- Only from `CONFIRMED`, and only **10 minutes after the start time** (`409 TOO_EARLY_FOR_NO_SHOW`, `details.allowedAt`).
- The customer's paid deposit is **forfeited**: the payment record gets `forfeitedAt` and `forfeitReason: "Customer did not show up"` (written first if missing). No refund record. Response: `depositForfeited`, `forfeitedAmount`.

### 7A.5 Other changes

- The 30% deposit is calculated in one place (`calculateDeposit`, `config/bookingRules.js`) and rounded to 2 decimals. Booking creation, the queue and the quote all use it, so the three always agree.
- `Payment.kind` separates the app deposit (`DEPOSIT`) from the cash paid at the salon (`REMAINING`). The cancellation and refund code only reads the deposit.
- Known limits: owner revenue statistics still add the full price of every completed booking, including unpaid remainders (`remainingPaid: false`). The `discountPercentage` set by discount suggestions is still not applied to prices (the remaining amount is total minus deposit). The lock behind "safe to repeat" is single-process.

---

## 7B. Substitute barber and salon cancellation (Implemented, phase 11)

When a barber cannot serve their paid bookings (the owner marks them unavailable, or they leave the salon), the **owner decides**. There is no accept or reject step for the customer or the barbers.

### 7B.1 The flow

1. The owner marks a barber unavailable (`POST /api/owner/barbers/:barberProfileId/unavailability`). The response already lists the affected bookings. The same list is available at any time from `GET /api/owner/bookings/needs-substitute`. **The owner app must take the owner straight to this list** and must not let them continue until each booking is substituted or cancelled.
2. For each booking, `GET /api/owner/bookings/:bookingId/substitute-options?branchId=` returns the other barbers of the salon as a recommendation list: barbers who are **free** at that date and time first (customer's earlier barbers, then higher rating and more reviews), each with a `why` list; the rest follow with `reasonCode` and `reason` (day off, outside working hours, on a break, on leave, unavailable that date, already booked). The same checks as a new booking apply. The weekly scheduled break is not checked (on hold).
3. `PATCH /api/owner/bookings/substitute` with `{ branchId, bookingId, substituteBarberProfileId, reason }` (**reason required**, 3 to 500 characters). The booking is moved at once. It stays `CONFIRMED` (an unanswered off-peak booking becomes `CONFIRMED` as well). Price, services and deposit stay the same; no new payment.
4. The booking chat follows the booking: the old barber leaves it, the new barber joins, the customer sees the new barber. Earlier messages stay in the thread.
5. Notifications (sent again if the booking is substituted twice): customer `BOOKING_SUBSTITUTED` (new barber, reason, "you can cancel up to 1 hour before for a refund"), new barber `BOOKING_ASSIGNED`, old barber `BOOKING_REASSIGNED`.
6. If the customer does not like it they cancel. More than 60 minutes before the start: **full refund**, normal `CANCELLED`. 60 minutes or less: late cancel, the deposit is forfeited, as in section 7. `GET .../cancellation-eligibility` and `refund-estimate` already return `refundsDeposit` and `refundPercentage: 100` in this case; `POST .../cancel` returns `depositRefunded` and `refundedAmount`. If the customer does nothing the booking stays confirmed (a no-show is handled as usual).
7. The barbers cannot accept, reject or cancel a substitution.

### 7B.2 No substitute: the owner cancels

`PATCH /api/owner/bookings/:bookingId/cancel` with `{ branchId, reason }` (reason required). Status `CANCELLED`, the **whole deposit is refunded**, the customer gets `BOOKING_CANCELLED_BY_SALON` (the barber too).

### 7B.3 Safety net: the owner does nothing

A cron job (every minute) looks at upcoming paid bookings whose barber is marked unavailable on that day or is no longer in the salon:

- **4 hours or less before the start:** the owner gets `SUBSTITUTE_NEEDED` once ("assign a substitute, or it is cancelled and refunded automatically at HH:MM").
- **2 hours or less before the start:** the booking is cancelled, the deposit is refunded in full, the customer gets `BOOKING_CANCELLED_BY_SALON` and the owner `BOOKING_AUTO_CANCELLED`.

If the owner marks a barber unavailable when the appointment is already less than 2 hours away, the booking is cancelled by the next cron run (within a minute). A booking already substituted is never touched.

### 7B.4 Removing a barber

`PATCH /api/owner/barbers/:barberProfileId/remove` is refused with `409 BARBER_HAS_UPCOMING_BOOKINGS` (`error.details.count`) while the barber has upcoming paid bookings. The owner lists them with `GET /api/owner/bookings/needs-substitute?branchId=&barberProfileId=` (every upcoming booking of that barber), substitutes or cancels each, then removes the barber. If a barber still ends up outside the salon (for example moved to another salon), the cron job above cancels their bookings.

### 7B.5 Errors (owner routes)

`BRANCH_NOT_FOUND` 404, `BOOKING_NOT_FOUND` 404, `SUBSTITUTE_BARBER_NOT_FOUND` 404, `UNAUTHORIZED` 403, `INVALID_STATE` 409 (the booking is not a paid, waiting booking), `ALREADY_STARTED` 409, `SAME_BARBER` 409, `SUBSTITUTE_BARBER_UNAVAILABLE` 409 (`error.details.reason` is the rule that failed, `error.message` says it in words), `SUBSTITUTE_SLOT_CONFLICT` 409 (someone took the slot a moment earlier). The old `branchId` problem is fixed: the substitute route did not accept `branchId`, so it could never be called.

### 7B.6 Known limits

- Notifications to the owner exist only for this flow so far.
- Barbers do not get a reminder before an appointment (customer only).
- Timer-flow bookings that are not paid yet (`PENDING_BARBER`, `PENDING_CUSTOMER`) are not substituted; they expire in minutes.

---

## 8. Background jobs and real-time events (Implemented)

`startCronJobs` is called from `app.js` (it was not before 2026-12-17, so none of these jobs had ever run). On the first start, old unanswered records are closed; timers and queue entries older than 10 minutes are closed without a notification.

Every 10 seconds: expire `PENDING_BARBER` and `PENDING_CUSTOMER` holds, advance the queue (section 5) and return unanswered reschedule requests to `CONFIRMED` (section 6).

Every minute (`utils/cronJob.js`):

1. Cancel `PENDING_BARBER_APPROVAL` bookings that reach the 1-hour mark unanswered, with a refund record when a payment exists.
2. Expire schedule-change requests older than 7 days.
3. Apply approved schedule changes.

A second cron job (`jobs/inAppNotificationJob.js`, every minute) delivers due in-app notifications, including the 1-hour appointment reminder scheduled when a booking is confirmed. WhatsApp reminders run from `jobs/whatsappReminderJob.js`.

Socket events:

| Event | Room | When |
| --- | --- | --- |
| `booking:new-request` | `barber:<barberUserId>` | A new `PENDING_BARBER` booking was created. |
| `booking:status-changed` | `user:<userId>` | A booking changed status for that user (section 8A). Payload `{ bookingId, status, type? }`. |
| `new_notification` | `user:<userId>` | Queue moves and request results (types in section 5, 8A and 13.3). Replaces `queue:promoted`, which was sent to a room nobody joined. |
| `barber:break-started`, `barber:break-ended` | see section 11 | A break starts, ends early or is cancelled. |

---

## 8A. Booking notifications and live status (Implemented, phase 10)

### 8A.1 New notifications

Each is saved, sent live (`new_notification`) and pushed (Expo). They are sent once per booking and user, so repeating an action never sends a second one.

| Type | To | When | Useful `data` |
| --- | --- | --- | --- |
| `BOOKING_ACCEPTED` | Customer | The barber accepted a timer-flow request: "pay the deposit of PKR X within 3 minutes". | `depositAmount`, `expiresAt` (the payment deadline) |
| `BOOKING_REQUEST` | Barber | A new timer-flow request. Before phase 10 only the live card was sent, so a barber with the app in the background heard nothing during the 2-minute window. | `bookingId`, `startTime` |
| `BOOKING_CANCELLED` | Barber | The customer cancelled: reason and "slot is free again". | `reason` (without the internal `LATE_CANCEL:` prefix), `isLateCancel` |
| `BOOKING_NO_SHOW` | Customer | The barber marked a no-show: the deposit is not refunded. | `depositForfeited` |
| `BOOKING_COMPLETED` | Customer | The visit is completed: points earned, or "PKR X is still unpaid, no points". | `pointsAwarded`, `remainingPaid`, `remainingAmount` |

### 8A.2 Reasons are shown

- `BOOKING_REJECTED` and `OFF_PEAK_REJECTED` now include the barber's reason ("Reason: ..."). It was required but never shown.
- `RESCHEDULE_REQUESTED` includes the barber's reason (section 6).
- `BOOKING_CANCELLED` includes the customer's reason.

### 8A.3 Live event `booking:status-changed`

The barber app already listened for this event ("planned backend event" in `BookingStatusToast.js`) but the backend never sent it. It is now sent to `user:<userId>` with `{ bookingId, status, type }` (`type` is the notification type behind it, missing when a service starts):

| Status | Sent for |
| --- | --- |
| `PENDING_BARBER`, `PENDING_BARBER_APPROVAL` | `BOOKING_REQUEST`, `OFF_PEAK_REQUEST` (to the barber) |
| `PENDING_CUSTOMER` | `BOOKING_ACCEPTED` (to the customer) |
| `CONFIRMED` | `BOOKING_CONFIRMED` (both) |
| `REJECTED` | `BOOKING_REJECTED`, `OFF_PEAK_REJECTED` (customer) |
| `EXPIRED` | `BOOKING_TIMEOUT` (customer), `BOOKING_EXPIRED` (barber) |
| `CANCELLED` | `BOOKING_CANCELLED` (barber), `OFF_PEAK_CANCELLED`, `RESCHEDULE_REJECTED` |
| `PENDING_CUSTOMER_RESCHEDULE` | `RESCHEDULE_REQUESTED` (customer) |
| `IN_PROGRESS` | a service started (both) |
| `NO_SHOW`, `COMPLETED` | `BOOKING_NO_SHOW`, `BOOKING_COMPLETED` (customer) |

Reschedule outcomes that put the booking back to `CONFIRMED` (accepted, expired, failed) do **not** send this event, because the barber toast treats `CONFIRMED` as "customer paid". They arrive as `new_notification` types `RESCHEDULE_ACCEPTED`, `RESCHEDULE_EXPIRED`, `RESCHEDULE_FAILED`; refresh the lists on those. The person who performs an action gets the answer in the HTTP response.

### 8A.4 Push notifications were not being sent (found and fixed)

The `pushTokens` field was removed from the user model by a merge on 2026-12-14. Mongoose silently ignores unknown fields, so since then **push tokens were not saved and no push notification was sent** (in-app and socket notifications were unaffected). The field is restored. Devices must register their token again on next launch (`POST /api/notifications/push-token`); tokens saved before 14 December are still in the database and work again.

### 8A.5 Push token hygiene

- When Expo answers `DeviceNotRegistered` for a token (app removed, permission off, new phone), the token is deleted from every account.
- A token belongs to one account: registering it for a user removes it from any other user, so a booking's push cannot reach the next person signed in on the same phone.
- Other Expo errors are only logged; delivery receipts are not read (they need a separate job).

Not covered: notifications to salon owners (none exist yet), a barber reminder before the appointment, WhatsApp (FYP-2, not verified).

---

### 8A.6 Owner notification, off-peak reschedule and unapproved salon (19 Dec 2026)

| Change | Detail |
| --- | --- |
| `SUBSTITUTE_NEEDED` carries the salon | `data.branchId` is in the notification, and the Expo push payload has `branchId` next to `bookingId`, so the owner app can open the right salon. No text, price or code is added to the push. |
| Barber booking details | `GET /api/barber/booking-requests/:bookingId` now has `isOffPeakBooking` (true or false). |
| Off-peak reschedule cutoff | A regular booking needs 60 minutes before the start, an off-peak booking 65 (the customer needs time to answer). `TOO_LATE_TO_RESCHEDULE` keeps its code and status 400, and now has `error.details: { cutoffMinutes, isOffPeakBooking }`. The message of an off-peak refusal says "less than 65 minutes". |
| Unapproved salon | Substitute list, substitute options, substitute, owner cancel, schedule set/edit and unavailability answer `403 BRANCH_NOT_APPROVED` instead of 500. |

Tests: `substituteBarber.test.js`, `rescheduleBooking.test.js`, `backendHandoverFixes.test.js`.

### 8A.7 Barber 1-hour reminder and owner notifications (20 Dec 2026)

**Barber reminder.** The `APPOINTMENT_REMINDER_1H` reminder is now scheduled for the customer **and** the barber, one hour before the appointment. The barber's text is "You have an appointment scheduled for HH:MM." (no customer data). When the owner gives the booking to a substitute, the old barber's reminder is cancelled and the new barber gets one (`moveAppointmentReminderToBarber`); the customer's stays. When the customer cancels, the pending reminders are cancelled. At send time a reminder is dropped anyway if the booking is no longer CONFIRMED.

**Owner notifications.** The owner of the booking's salon (looked up from the branch) gets:

| Type | When | `data` |
|---|---|---|
| `OWNER_BOOKING_CANCELLED` | A customer cancels a booking | bookingId, branchId, barberId, startTime, isLateCancel |
| `OWNER_BOOKING_NO_SHOW` | The barber marks a no-show | bookingId, branchId, barberId, startTime |
| `OWNER_OFF_PEAK_DECLINED` | A barber declines a paid off-peak booking, or does not answer in time (cron) | same, plus byTimeout |

Already existing: `SUBSTITUTE_NEEDED` and `BOOKING_AUTO_CANCELLED`. The texts have no customer name, price or appointment code. A missing owner never fails the booking action (errors are logged only). **Frontend:** show these types in the owner notification list and open the booking or the salon from `data.bookingId` and `data.branchId`. Not added: new-booking and completion notices to the owner (they would be one per booking and mostly noise); say so if you want them.

Tests: `tests/unit/ownerBarberNotifications.test.js` (7).

### 8A.8 Loyalty confirmation through n8n (M7, P4-44)

**Idea.** The backend decides, n8n only carries the message. n8n never credits points and never writes the message text.

**Flow.**
1. `finishService` awards the points as before (ledger row `earn:{bookingId}`). If points > 0 the backend stores one `LOYALTY_CREDITED` event in `automationevents` (`eventId = loyalty-credited:{bookingId}`, version 1, `delayMinutes` 0). Unpaid or zero-point visits store nothing.
2. The event is sent to n8n at once, and again by a cron every 30 seconds while it is due. The request is signed: header `x-trimly-timestamp` (ms), `x-trimly-signature` = hex HMAC-SHA256 of `<timestamp>.<raw body>` with `M7_WEBHOOK_SECRET`, plus `x-trimly-shared-secret`. The body has only `version, eventId, type, bookingId, occurredAt, delayMinutes`.
3. n8n verifies, answers 202, and calls `POST /api/internal/m7/dispatch` with `{ "version": 1, "eventId": "..." }`, `Authorization: Bearer <M7_SERVICE_TOKEN>` and its own signature (`M7_CALLBACK_SECRET`, same convention). No user token.
4. The backend rechecks the booking (COMPLETED, remaining cash paid) and the ledger (positive EARN row of the same customer), then creates the `LOYALTY_EARNED` notification (in-app, socket, push). Answer `data.status`: `SENT`, `DUPLICATE` (already sent, also for parallel calls), `SKIPPED` with `reason` (`BOOKING_NOT_COMPLETED`, `VISIT_UNPAID`, `NO_POINTS_CREDITED`, `CUSTOMER_MISMATCH`, `BOOKING_NOT_FOUND`, `FEATURE_DISABLED`) or `TOO_EARLY` with `dueAt` (the due time is `occurredAt + delayMinutes`, never the call time).

**Errors.** 401 `INVALID_SERVICE_TOKEN` / `INVALID_SIGNATURE` (wrong token, secret, body changed, timestamp older than 5 minutes), 400 `VALIDATION_ERROR` / `INVALID_JSON`, 404 `EVENT_NOT_FOUND`, 503 `AUTOMATION_NOT_CONFIGURED`, 500 `DELIVERY_FAILED` (n8n retries).

**Retries.** Sending to n8n: first attempt plus 3 retries (after 30 s, 2 min, 10 min); then `deliveryStatus = FAILED` and one log line. An event n8n accepted but never answered for in 10 minutes is sent again; this is safe because the callback is idempotent. A reconcile job (every 5 minutes) also creates events for EARN rows created after `M7_RECONCILE_FROM` that have none (a crash between the points and the event). Older rows are never replayed; leave the variable empty to switch reconcile off.

**The message.** `LOYALTY_EARNED`, title "Loyalty points added", text with no numbers. `row.data` = `{ bookingId, pointsAwarded, recipientRole: "CUSTOMER" }`. The push has a generic body and flat data (`type, recipientId, recipientRole, notificationId, sentAt, bookingId`) with no points. The app reads the balance when it opens. With the feature on, `BOOKING_COMPLETED` says "Thank you for visiting. Your visit is completed." (no points); with it off, the old text stays and nothing is sent to n8n.

**Settings (repo-root `.env`).** `M7_LOYALTY_ENABLED` (default false), `N8N_LOYALTY_WEBHOOK_URL`, `M7_WEBHOOK_SECRET`, `M7_SHARED_SECRET`, `M7_CALLBACK_SECRET`, `M7_SERVICE_TOKEN`, `M7_RECONCILE_FROM`. n8n reads the same values as `TRIMLY_WEBHOOK_SECRET`, `TRIMLY_SHARED_SECRET`, `TRIMLY_CALLBACK_SECRET`, `TRIMLY_SERVICE_TOKEN`, `TRIMLY_API_URL` from `D:\n8n_project\trimly_env.bat` (not committed). n8n also needs `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`. Workflow file: `backend/automation/n8n/loyalty-confirmation.workflow.json`. In production use HTTPS and new secrets.

**Known limits.** The event is written right after the points, not in one database transaction (the server has no replica set); the reconcile job covers that gap. n8n has no duplicate filter of its own on purpose: a repeated send is harmless because the backend answers `DUPLICATE`.

Tests: `tests/unit/loyaltyAutomation.test.js` (18).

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
| `GET` | `/api/bookings/queue` | My current queue entry, or `null`. |
| `DELETE` | `/api/bookings/queue/:queueId` | Leave the queue. |
| `GET` | `/api/bookings/:bookingId` | Booking details. |
| `GET` | `/api/bookings/:bookingId/status` | Status and hold expiry. |
| `GET` | `/api/bookings/:bookingId/appointment-code` | Appointment code. |
| `PATCH` | `/api/bookings/:bookingId/pay` | Pay the deposit (mock gateway), confirm and record the payment. Optional body `{ paymentMethod: "JAZZCASH" | "EASYPAISA" }`. Safe to repeat. |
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
| `PATCH` | `/api/bookings/:bookingId/barber-reschedule` | Propose a new time (`newStartTime`, optional `newDate`, required `reason`). |
| `PATCH` | `/api/bookings/:bookingId/start` | Start the service (`customerPresent: true`), not before the appointment time. Returns `remainingAmount`. |
| `PATCH` | `/api/bookings/:bookingId/complete` | Complete the service. Body `{ customerPaid: boolean }` is required (did the customer pay the rest?). |
| `PATCH` | `/api/bookings/:bookingId/no-show` | Mark no-show, from 10 minutes after the start time. The deposit is forfeited. |
| `POST` | `/api/barber/break` | Take a break now or book one for later today. See section 11. |
| `GET` | `/api/barber/break/today` | Today's breaks and daily limit usage. |
| `DELETE` | `/api/barber/break/:breakId` | Cancel an upcoming break (a running one is ended). |
| `GET` | `/api/barber/break/active` | The break in progress, or `null`. |
| `DELETE` | `/api/barber/break/active` | End the running break now. |

Barber errors: `BOOKING_NOT_FOUND` (404), `INVALID_STATE` (400), `TIMER_EXPIRED` (400, the booking is moved to `EXPIRED`), `CUSTOMER_NOT_PRESENT` (400).

### Owner (booking related, section 7B)

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/owner/bookings/needs-substitute?branchId=&barberProfileId=` | Bookings whose barber cannot serve them; with `barberProfileId`, every upcoming booking of that barber. |
| `GET` | `/api/owner/bookings/:bookingId/substitute-options?branchId=` | Barbers who can take the booking, free ones first, with the reason for the others. |
| `PATCH` | `/api/owner/bookings/substitute` | Give the booking to another barber (`branchId`, `bookingId`, `substituteBarberProfileId`, required `reason`). |
| `PATCH` | `/api/owner/bookings/:bookingId/cancel` | Cancel a paid booking nobody can serve (`branchId`, required `reason`); full refund. |

---

## 10. Work queue and phase plan

| Item | State |
| --- | --- |
| Slot consolidation (sections 4.2 to 4.5) | Implemented. Tests: `slotConsolidation.test.js`, `availableSlotsBlocking.test.js`, `requestBookingSchedule.test.js`. |
| Break phase (section 11) | Implemented (2026-12-16): booking checks, later-today breaks, cancel and today's list, duty checks, buffer rule, unavailable slots, owner policy validation and update fix, socket events, queue promotion check. Tests: `barberBreak.test.js`, `ownerBreakPolicy.test.js`. |
| Off-peak repair (section 3) | Implemented (2026-12-16). Tests: `offPeak.test.js`. |
| Queue rework (section 5). | Implemented (2026-12-17). Tests: `bookingQueue.test.js`. |
| Barber dashboard hourly timeline slots | Unchanged for now (separate logic in `barberDashboardService.js`). |
| Payment, cancellation, reschedule, notifications, substitute (sections 6 to 8A) | Implemented (phases 7 to 11). Tests: `rescheduleBooking.test.js`, `customerCancellation.test.js`, `paymentAndService.test.js`, `bookingNotifications.test.js`, `substituteBarber.test.js`. |
| Whole journeys (request to completed, rejection, expiry, off-peak, reschedule, cancel, no-show, substitute, double presses) | Implemented (phase 12). Test: `bookingLifecycle.test.js`. |

### Phase plan for the rest of the booking module

Every phase follows the same steps: read the code and report gaps, agree the rules, fix, add tests, update this document, and collect the frontend changes in "Frontend impact" below. The frontend is tested once at the end.

| # | Phase | State |
| --- | --- | --- |
| 1 | Booked slots block correctly (`statusId` populate bug) | Done |
| 2 | Weekly schedule validation on booking creation | Done |
| 3 | Slot consolidation, closing-time overshoot, shared config | Done |
| 4 | Barber breaks | Done |
| 5 | Off-peak flow, break-now refusal, break reminder, temporary leave check | Done |
| 6 | Queue, one booking per customer, booking cron started | Done |
| 7 | Barber reschedule (any date, same rules as a new booking, held times, refund on reject) | Done |
| 8 | Cancellation and refunds (paid deposit forfeited on customer cancel, late-cancel tag, one policy function) | Done |
| 9 | Payment and confirmation (deposit payment record at pay time, idempotent pay, start and no-show timing, remaining cash at completion) | Done |
| 10 | Notifications for booking events (accepted, request push, cancelled, no-show, completed, reasons, live status event, push token repair) | Done |
| 11 | Substitute barber (owner assigns directly, owner cancel with refund, automatic cancel 2 hours before, barber removal guard) | Done |
| 12 | Full-lifecycle automated tests and final frontend checklist for Zain (section 13.0) | Done |

### Frontend impact (general contract)

Testing steps, known app bugs and break-related work are in section 13. The list below is the general contract.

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
| Queue promotion (cron) | Not promoted when the service overlaps a break. The queued customer keeps waiting. |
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
- Barber reschedule does not check the weekly scheduled break either (same hold).
- The weekly scheduled break is on hold pending a team decision. It is unchanged: its slots are still hidden, the buffer still counts against it, and it does not use the daily limit.
- The socket events are broadcast to everyone for now.

---

## 12. Barber recommendations by availability (Implemented)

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

---

## 13. Frontend checklist for Zain (updated after every phase)

Tested once, after all backend phases are done.

### 13.0 Handover summary: everything the apps must do (start here)

The backend booking module is finished (phases 1 to 12). Sections 13.1 to 13.3 hold the detail; this part is the short list, in the order to do it.

**A. Breaking changes: the app stops working correctly without these**

| What | Why |
| --- | --- |
| Barber **Complete** must send `{ customerPaid: true \| false }` after asking "Did the customer pay PKR X?". | Without it the route answers 400 `PAYMENT_CONFIRMATION_REQUIRED`. |
| Barber **reschedule** must send a `reason` (3 to 500 characters). | Without it the route answers 400. |
| **Register the push token again** on every app start (`POST /api/notifications/push-token`). | Tokens were not stored from 14 December to 18 December. |
| Owner **substitute** must send `branchId` and `reason`. | The route could not be called before. |
| Barber **Start** is allowed only from the appointment time; **No-show** only from 10 minutes after it. | Earlier calls are refused with `TOO_EARLY_TO_START` and `TOO_EARLY_FOR_NO_SHOW`. |
| The customer cancel screen must show the real outcome (deposit kept, refunded, or late cancel) from `calculate-refund` before confirming. | A paid cancel loses the deposit unless the salon changed the barber. |

**B. Screens to build or change**

| App | Screen | Sections |
| --- | --- | --- |
| Customer | Booking request with queue ("already in progress, join queue"), queue position and leave | 5 |
| Customer | Payment screen with a countdown to `expiresAt`; treat `alreadyPaid` as success | 7A.1, 8A |
| Customer | Cancel confirmation (deposit kept, refunded, or late) and the slot screen again with `rebook` | 7 |
| Customer | Answer a barber's new time (Accept / Reject, countdown), and "Message the barber" instead of a reschedule button | 6 |
| Customer | Notice that the salon changed the barber, with "cancel for a refund until 1 hour before" | 7B |
| Barber | Request screen (also for off-peak, warning when the booking runs past closing) with a required reject reason | 3, 4.4 |
| Barber | Start, Complete (paid question), No-show buttons with their timing messages | 7A |
| Barber | Reschedule form with date, time and reason | 6 |
| Barber | Breaks (start now or later, today's list, end break) | 11 |
| Owner | "Needs substitute" screen opened right after marking a barber unavailable, the recommendation list, the reason field and "Cancel booking" | 7B |
| Owner | Barber removal: show `BARBER_HAS_UPCOMING_BOOKINGS` and open the same list for that barber | 7B.4 |
| Owner | Break limit setting | 11 |

**C. Real-time events**

| Event | Room | Use |
| --- | --- | --- |
| `booking:new-request` | barber | New request card |
| `booking:status-changed` `{ bookingId, status, type? }` | customer and barber | Refresh lists; the barber toast treats `CONFIRMED` as "customer paid" |
| `new_notification` | user | Show and save the notification, open the screen for its type |
| `barber:break-started`, `barber:break-ended` | see section 11 | Reload slots |

**D. Every notification type and the screen it opens**

| Type | To | Opens |
| --- | --- | --- |
| `BOOKING_REQUEST`, `OFF_PEAK_REQUEST` | Barber | Request details |
| `BOOKING_ACCEPTED` | Customer | Payment screen (`data.expiresAt`) |
| `BOOKING_CONFIRMED` | Both | Booking details |
| `BOOKING_REJECTED`, `OFF_PEAK_REJECTED`, `BOOKING_TIMEOUT` | Customer | Slot screen (`data.rebook`) |
| `BOOKING_EXPIRED` | Barber | Booking list |
| `QUEUE_PROMOTED`, `QUEUE_SLOT_TAKEN`, `QUEUE_EXPIRED` | Customer | Queue or slot screen (`bookingId` is a queue id for the last two) |
| `OFF_PEAK_CANCELLED` | Customer | Booking details (refund) |
| `RESCHEDULE_REQUESTED` | Customer | Answer screen |
| `RESCHEDULE_ACCEPTED`, `RESCHEDULE_REJECTED`, `RESCHEDULE_EXPIRED`, `RESCHEDULE_FAILED` | Barber (and customer for some) | Booking details |
| `BOOKING_CANCELLED` | Barber | Booking list |
| `BOOKING_NO_SHOW`, `BOOKING_COMPLETED` | Customer | Booking details |
| `BOOKING_SUBSTITUTED` | Customer | Booking details (new barber, cancel for refund) |
| `BOOKING_ASSIGNED`, `BOOKING_REASSIGNED` | Barber | Booking details / list |
| `BOOKING_CANCELLED_BY_SALON` | Customer and barber | Booking details (full refund) |
| `SUBSTITUTE_NEEDED`, `BOOKING_AUTO_CANCELLED` | Owner | "Needs substitute" screen / booking details |
| `APPOINTMENT_REMINDER_1H` | Customer | Booking details |
| `BREAK_OVER` | Customer | Barber profile (not a booking) |

**E. Known limits and later work**

- The weekly scheduled break is on hold until the team decides; the discount (`discountPercentage`) is not applied to prices.
- The deposit payment is a mock gateway (`MOCK-uuid`); a real JazzCash / Easypaisa integration is later work. WhatsApp and n8n are FYP-2.
- The lock used for one-at-a-time actions works in a single server process; running several processes needs a shared lock.
- Owner statistics count unpaid remainders; barbers get no pre-appointment reminder; owners are notified only for substitution.
- Payments made before phase 9 may have no payment record; a backfill creates it when a refund or forfeit needs one.

### 13.1 How to test on the app

| # | Steps | Expected | API |
| --- | --- | --- | --- |
| 1 | As a customer, book a slot, then open the same barber, date and services again. | The booked time is no longer offered. | `POST /api/bookings`<br>`GET /api/customer/barbers/:barberId/available-slots` |
| 2 | Pick a long service near closing time. | Slots may end up to 60 minutes after closing, never more. | `GET /api/customer/barbers/:barberId/available-slots` |
| 3 | Barber dashboard: "Take a break", 20 minutes, with a reason. | Break starts now and appears on today's timeline. | `POST /api/barber/break`<br>`GET /api/barber/break/today` |
| 4 | While that break runs, open the barber's slots as a customer. | Times overlapping the break cannot be booked. | `GET /api/customer/barbers/:barberId/available-slots` |
| 5 | Try a break that would cover a confirmed booking or a pending request. | Refused with a booking-conflict message. | `POST /api/barber/break` |
| 6 | Try a break while a service is not completed, then complete it and retry. | Refused, then allowed. | `POST /api/barber/break`<br>`PATCH /api/bookings/:bookingId/complete` |
| 7 | Take breaks until the daily limit is used up. | The next break is refused. | `POST /api/barber/break`<br>`GET /api/barber/break/today` |
| 8 | Next day, open the break screen again. | The full limit is available; unused minutes do not carry over. | `GET /api/barber/break/today` |
| 9 | Try a break on a day off or after duty hours. | Refused. | `POST /api/barber/break` |
| 10 | After duty hours, open a barber. | Only the next duty date is offered. | `GET /api/customer/barbers/:barberId/available-dates`<br>`GET /api/customer/barbers/:barberId/available-slots` |
| 11 | Book that slot. | Booking is paid at once and waits for the barber; the barber can accept or reject it. | `POST /api/bookings`<br>`PATCH /api/bookings/:bookingId/accept`<br>`PATCH /api/bookings/:bookingId/reject` |
| 12 | Cancel that booking as the customer. | Cancelled; the paid deposit is not refunded (`depositForfeited: true`). | `PATCH /api/bookings/:bookingId/cancel` |
| 13 | Barber takes a temporary leave for two hours. | Those slots disappear. | `GET /api/customer/barbers/:barberId/available-slots` |
| 14 | While a break runs, try to book that barber. | Refused with "book after HH:MM". | `POST /api/bookings` |
| 15 | Open recommended barbers while one is on a break and one on leave (after 13.3 is built). | Three headings: Available, On break, On leave. A favourite on leave is still listed. | `GET /api/customer/me/recommended-barbers` |
| 16 | Open a barber whose weekly schedule has a day off. | That date is not offered. | `GET /api/customer/barbers/:barberId/available-dates` |
| 17 | Select two services and open the slots. | Slot length covers both services; prices and durations are added up. | `GET /api/customer/barbers/:barberId/available-slots`<br>`POST /api/bookings` |
| 18 | Open today's slots in the afternoon. | Times that have passed are not listed. | `GET /api/customer/barbers/:barberId/available-slots` |
| 19 | Two customers pick the same slot. | The second is told they joined the queue, not that the booking was made. | `POST /api/bookings` |
| 20 | Request a slot; with a second account open the same slot. | It says the slot is in progress and offers to join the queue. | `GET /api/customer/barbers/:barberId/available-slots`<br>`POST /api/bookings` |
| 21 | Barber rejects the first request (or waits 2 minutes). | The second customer's request reaches the barber; both customers are notified. | `PATCH /api/bookings/:bookingId/reject` |
| 22 | First customer is accepted and pays while another waits. | The waiting customer is told the slot is booked. | `PATCH /api/bookings/:bookingId/accept`<br>`PATCH /api/bookings/:bookingId/pay` |
| 23 | With one active booking, try to book any other slot or barber. | Refused until the first booking ends. | `POST /api/bookings` |
| 24 | Join a queue with two or three services, then leave it. | The slot screen opens again with the same salon, barber and services. | `GET /api/bookings/queue`<br>`DELETE /api/bookings/queue/:queueId` |
| 25 | As the barber, start a second service before completing the first. | Refused with "complete your current service first". | `PATCH /api/bookings/:bookingId/start`<br>`PATCH /api/bookings/:bookingId/complete` |
| 26 | Barber moves a confirmed appointment to another date. | The customer is notified at once with the old and new time. | `PATCH /api/bookings/:bookingId/barber-reschedule` |
| 27 | While it waits, open the new time as another customer. | It shows as booked; the old time is booked too. | `GET /api/customer/barbers/:barberId/available-slots` |
| 28 | Customer accepts. | The appointment shows the new date and time, no payment is asked, the barber is notified. | `PATCH /api/bookings/:bookingId/respond-reschedule` |
| 29 | Customer rejects. | The appointment is cancelled and the full deposit is refunded. | `PATCH /api/bookings/:bookingId/respond-reschedule`<br>`GET /api/bookings/:bookingId/refund-status` |
| 30 | Customer does not answer for 5 minutes. | The appointment stays at the old time; both are told nothing changed. | `GET /api/bookings/:bookingId` |
| 31 | Barber proposes a time in a one-off break, on leave, outside working hours or in under 1 hour. | Refused with the reason from the server. | `PATCH /api/bookings/:bookingId/barber-reschedule` |
| 32 | Barber moves an off-peak (paid in advance) appointment that is more than 65 minutes away. | The customer gets the deadline "answer before HH:MM", not 5 minutes. | `PATCH /api/bookings/:bookingId/barber-reschedule`<br>`GET /api/notifications` |
| 33 | Off-peak customer accepts or rejects hours later, before the deadline. | Accept moves the booking; reject cancels it and refunds the deposit. | `PATCH /api/bookings/:bookingId/respond-reschedule` |
| 34 | Off-peak customer does not answer until 1 hour before the appointment. | The booking stays as it was; both are told nothing changed. | `GET /api/bookings/:bookingId` |
| 35 | Open a paid, confirmed booking and look at the cancel screen. | It warns that the deposit is not refunded (`forfeitedAmount`), and shows the late-cancel note when 60 minutes or less are left. | `GET /api/bookings/:bookingId/cancellation-eligibility`<br>`GET /api/bookings/:bookingId/calculate-refund` |
| 36 | Cancel it more than 1 hour before the start. | Cancelled, deposit forfeited, no `LATE_CANCEL`. The slot screen opens with the same salon, barber, date and services. | `PATCH /api/bookings/:bookingId/cancel` |
| 37 | Cancel another paid booking 30 minutes before the start. | Same, but the reason starts with `LATE_CANCEL:` (the barber's no-show risk for that customer goes up). | `PATCH /api/bookings/:bookingId/cancel` |
| 38 | Cancel while still waiting for the barber or the payment. | Cancelled with nothing lost (`depositForfeited: false`). | `PATCH /api/bookings/:bookingId/cancel` |
| 39 | While the barber's new time is waiting, try to cancel. | Refused with `RESCHEDULE_PENDING`; the screen shows Accept / Reject only. | `PATCH /api/bookings/:bookingId/cancel`<br>`GET /api/bookings/:bookingId/cancellation-eligibility` |
| 40 | After a cancel, open the booking's refund info. | "Deposit not refunded" for a customer cancel; the refund amount for a rejected reschedule or off-peak rejection. | `GET /api/bookings/:bookingId/refund-status`<br>`GET /api/bookings/:bookingId/cancellation-details` |
| 41 | Pay the deposit, then tap Pay again quickly. | One payment; the second answer says the deposit is already paid, same appointment code. | `PATCH /api/bookings/:bookingId/pay` |
| 42 | Pay after the 3-minute timer. | Refused with `TIMER_EXPIRED`; the booking is expired. | `PATCH /api/bookings/:bookingId/pay` |
| 43 | As the barber, try to start a confirmed appointment before its time. | Refused with `TOO_EARLY_TO_START`; start works once the time has come. | `PATCH /api/bookings/:bookingId/start` |
| 44 | Start it and open the in-progress screen. | It shows the remaining amount (total minus deposit). | `PATCH /api/bookings/:bookingId/start` |
| 45 | Complete it and answer "Yes, the customer paid". | Completed; the customer earns loyalty points. | `PATCH /api/bookings/:bookingId/complete`<br>`GET /api/customer/me/loyalty` |
| 46 | Complete another and answer "No". | Completed with the unpaid amount shown; no points. | `PATCH /api/bookings/:bookingId/complete` |
| 47 | Mark a no-show before 10 minutes past the start, then after. | Refused with the time, then allowed; the customer loses the deposit. | `PATCH /api/bookings/:bookingId/no-show` |
| 48 | Barber accepts a request while the customer's app is in the background. | The customer gets a push "pay the deposit within 3 minutes". Tapping it opens the payment screen. | `PATCH /api/bookings/:bookingId/accept`<br>`GET /api/notifications` |
| 49 | A customer requests a slot while the barber's app is in the background. | The barber gets a push within seconds (2-minute window). | `POST /api/bookings` |
| 50 | The customer cancels a confirmed booking. | The barber gets "Booking cancelled" with the reason, and the bookings list refreshes. | `PATCH /api/bookings/:bookingId/cancel` |
| 51 | The barber marks a no-show; then completes another visit (paid, then unpaid). | The customer gets the no-show notice, then the "points earned" or "PKR X still unpaid" notice. | `PATCH /api/bookings/:bookingId/no-show`<br>`PATCH /api/bookings/:bookingId/complete` |
| 52 | The barber rejects a request with a reason. | The customer's notification shows "Reason: ...". | `PATCH /api/bookings/:bookingId/reject` |
| 53 | The barber proposes a new time without a reason, then with one. | 400 without it; with it the customer's notification shows the reason. | `PATCH /api/bookings/:bookingId/barber-reschedule` |
| 54 | While the barber has the app open, the customer pays. | The "customer paid" toast appears and the list refreshes without pulling. | socket `booking:status-changed` |
| 55 | Sign in on a phone, sign out, sign in as someone else, create a booking for the first user. | The push goes to the first user's devices only. | `POST /api/notifications/push-token` |
| 56 | The owner marks a barber unavailable for a date that has bookings. | The response lists the bookings and the owner app goes to the "needs substitute" screen; the owner cannot leave it with bookings still unresolved. | `POST /api/owner/barbers/:barberProfileId/unavailability`<br>`GET /api/owner/bookings/needs-substitute` |
| 57 | Open one of those bookings. | A list of the other barbers: free ones first with "why", the rest with the reason they cannot. | `GET /api/owner/bookings/:bookingId/substitute-options` |
| 58 | Pick a barber and write a reason. | The booking moves at once and stays confirmed. The customer gets "Your barber was changed", the new barber "Booking assigned", the old barber "Booking moved". | `PATCH /api/owner/bookings/substitute` |
| 59 | As the customer, open the chat of that booking. | The new barber is in it; the old barber no longer sees it. | chat endpoints |
| 60 | As the customer, cancel that booking more than 1 hour before; then another one inside the last hour. | The first: refund, normal cancel (`depositRefunded: true`). The second: late cancel, no refund. The cancel screen shows the right text before confirming. | `GET .../cancellation-eligibility`<br>`GET .../refund-estimate`<br>`PATCH /api/bookings/:bookingId/cancel` |
| 61 | The owner has no substitute and cancels the booking with a reason. | The customer gets "Booking cancelled by the salon" with a full refund. | `PATCH /api/owner/bookings/:bookingId/cancel` |
| 62 | Leave a booking of an unavailable barber alone until 2 hours before. | The owner gets a reminder at 4 hours; at 2 hours the booking is cancelled and refunded automatically and the owner is told. | cron, `GET /api/notifications` |
| 63 | Try to remove a barber who has upcoming bookings. | Refused with the number of bookings; after substituting them, removal works. | `PATCH /api/owner/barbers/:barberProfileId/remove` |

Booking a later break, cancelling, ending early and the greyed break slots need the work in 13.3 first. Once built, test: a later break appears to customers immediately; cancelling it returns the minutes; a 30-minute service ending at the break start is bookable while a 45-minute one is greyed with the reason.

The owner break limit has no app screen yet. It is covered by `ownerBreakPolicy.test.js`.

### 13.2 Booking bugs found in the app, with fixes

| Bug | Where | Fix | API |
| --- | --- | --- | --- |
| The 10-minute chip is always rejected (minimum is 15). | `components/Barber/BreakModal.js` | Remove the chip. | `POST /api/barber/break` |
| No way to enter a custom duration such as 33 minutes. | `BreakModal.js` | Add a numeric input (15 to 60). | `POST /api/barber/break` |
| Booking errors show a generic text because the app reads `data.message`. | `BookingReviewScreen.js`, `BookingDetailsScreen.js` | Read `data.error.message` first, then `data.message`. | `POST /api/bookings` |
| Every 409 shows "no longer available", hiding reasons such as a break or leave. | `BookingReviewScreen.js` | Show the server message. | `POST /api/bookings` |
| The booking screen does not say that an off-peak deposit is paid immediately and not refunded on cancel. | `BookingReviewScreen.js` | Show this before the customer confirms when `bookingFlow` is `OFF_PEAK`. | `GET /api/customer/barbers/:barberId/available-slots`<br>`POST /api/bookings` |
| An off-peak request has no Accept or Reject on this screen: it checks only `PENDING_BARBER`. | `BookingRequestDetailsScreen.js` | Treat `PENDING_BARBER_APPROVAL` as pending too (no countdown). | `GET /api/barber/booking-requests/:bookingId`<br>`PATCH /api/bookings/:bookingId/accept`<br>`PATCH /api/bookings/:bookingId/reject` |
| An off-peak booking shows no waiting text and no status refresh: both skip `PENDING_BARBER_APPROVAL`. | `BookingScreen.js` | Include that status. | `GET /api/bookings/upcoming`<br>`GET /api/bookings/:bookingId/status` |

### 13.3 New work in the app

| Item | Depends on backend | API |
| --- | --- | --- |
| "End break" button (`DELETE /api/barber/break/active`). | Ready | `DELETE /api/barber/break/active` |
| "On break" badge from `currentBreak` in the barber list. | Ready | `GET /api/customer/salons/:branchId/barbers` |
| Listen to `barber:break-started` / `barber:break-ended` and reload slots. | Ready | socket `barber:break-started`<br>socket `barber:break-ended` |
| Show slots with `isAvailable: false` greyed, with their `message`. `BookingDetailsScreen.js` currently removes them. | Ready | `GET /api/customer/barbers/:barberId/available-slots` |
| Barber: pick a start time when taking a break (`startTime`). | Ready | `POST /api/barber/break` |
| Barber: list today's breaks with remaining minutes, and cancel an upcoming one. | Ready | `GET /api/barber/break/today`<br>`DELETE /api/barber/break/:breakId` |
| Owner: screen to change the break limit (`PUT /api/owner/salon/:branchId/policy`). | Ready | `PUT /api/owner/salon/:branchId/policy` |
| Show the server message for break errors: `BREAK_CONFLICTS_WITH_BOOKING`, `ACTIVE_BOOKING_EXISTS`, `BREAK_LIMIT_EXCEEDED`, `BREAK_OVERLAP`, `BREAK_IN_PAST`, `NOT_WORKING_TODAY`, `OUTSIDE_WORKING_HOURS`, `BARBER_UNAVAILABLE`. | Ready | `POST /api/barber/break` |
| Loading indicator while available dates and slots load. Check the existing one covers both. | Ready | `GET /api/customer/barbers/:barberId/available-dates`<br>`GET /api/customer/barbers/:barberId/available-slots` |
| Closing-time tooltip for slots with `endsAfterClosing: true`. | Ready | `GET /api/customer/barbers/:barberId/available-slots` |
| Warning on the barber request screen when `exceedsWorkingHours` is true. | Ready | `GET /api/barber/booking-requests/:bookingId`<br>socket `booking:new-request` |
| Barber card: "On break (reason), back at HH:MM" from `currentBreak`; do not open the barber while it is set. | Ready | `GET /api/customer/salons/:branchId/barbers` |
| "Set a reminder" button on that card (`break-reminder`). | Ready | `POST /api/customer/barbers/:barberId/break-reminder` |
| Recommended barbers screen with the headings in section 12 (the app does not call the recommendation endpoints yet). | Ready | `GET /api/customer/me/recommended-barbers`<br>`GET /api/customer/me/recommendations`<br>`POST /api/customer/barbers/:barberId/break-reminder` |
| Payment screen: send nothing (works as before) or `paymentMethod` (`JAZZCASH` / `EASYPAISA`) if a choice is shown. Treat `alreadyPaid: true` as success. Read `data.error.code` for `TIMER_EXPIRED`, `INVALID_STATE` (status is now 409). | Ready | `PATCH /api/bookings/:bookingId/pay` |
| Barber: **Complete must ask "Did the customer pay PKR X?"** (X = `remainingAmount` from the start response or the request details) with Yes / No, and send `{ customerPaid: true | false }`. Completing without it now fails with 400. Show the returned message (unpaid amount, no points). | Ready | `PATCH /api/bookings/:bookingId/start`<br>`PATCH /api/bookings/:bookingId/complete` |
| Barber: show the server message for `TOO_EARLY_TO_START` and `TOO_EARLY_FOR_NO_SHOW` (`details.startsAt` / `details.allowedAt`); disable Start before the appointment time and No-show until 10 minutes after it. | Ready | `PATCH /api/bookings/:bookingId/start`<br>`PATCH /api/bookings/:bookingId/no-show` |
| **Re-register the push token on app start** (`POST /api/notifications/push-token`): push tokens were not stored from 14 December until this fix, so every device must register again. | Ready | `POST /api/notifications/push-token` |
| Handle notification types `BOOKING_ACCEPTED` (open the payment screen, countdown to `data.expiresAt`), `BOOKING_CANCELLED`, `BOOKING_NO_SHOW`, `BOOKING_COMPLETED` on tap. | Ready | `GET /api/notifications`<br>socket `new_notification` |
| Listen to `booking:status-changed` (`{ bookingId, status, type }`) on both apps and refresh the booking lists. Do not show the "paid" toast for it unless `status` is `CONFIRMED`. | Ready | socket `booking:status-changed` |
| Barber reschedule form: add a required **reason** field. Customer reschedule screen: show `data.reason` from the `RESCHEDULE_REQUESTED` notification. Rejection and off-peak rejection notifications now include the barber's reason in `message`. | Ready | `PATCH /api/bookings/:bookingId/barber-reschedule`<br>`GET /api/notifications` |
| **Owner: substitute flow.** After "mark barber unavailable" go to a screen listing `GET /api/owner/bookings/needs-substitute`; each row opens the recommendation list (`substitute-options`), a reason field and a "Cancel booking" alternative. Do not let the owner leave the screen while bookings remain. Also open it from the barber remove flow with `barberProfileId` and show `BARBER_HAS_UPCOMING_BOOKINGS`. | Ready | `GET /api/owner/bookings/needs-substitute`<br>`GET /api/owner/bookings/:bookingId/substitute-options`<br>`PATCH /api/owner/bookings/substitute`<br>`PATCH /api/owner/bookings/:bookingId/cancel` |
| Handle notification types `BOOKING_SUBSTITUTED` (customer: show the new barber and the "cancel up to 1 hour before for a refund" text), `BOOKING_ASSIGNED`, `BOOKING_REASSIGNED`, `BOOKING_CANCELLED_BY_SALON` (customer and barber), `SUBSTITUTE_NEEDED` and `BOOKING_AUTO_CANCELLED` (owner). | Ready | `GET /api/notifications`<br>socket `new_notification` |
| Customer cancel screen: when `refundsDeposit` is true (eligibility) or `refundPercentage` is 100 (estimate), show "Your deposit will be refunded"; the cancel response has `depositRefunded` and `refundedAmount`. | Ready | `GET .../cancellation-eligibility`<br>`GET .../refund-estimate`<br>`PATCH /api/bookings/:bookingId/cancel` |
| Customer "Cancel booking" button with a confirmation that shows the deposit warning (`forfeitedAmount`, `isLateCancel`) from `calculate-refund` and a required reason field. Hide or disable it when `eligible` is false and show `reason` (for `RESCHEDULE_PENDING` show the Accept / Reject screen instead). | Ready | `GET /api/bookings/:bookingId/cancellation-eligibility`<br>`GET /api/bookings/:bookingId/calculate-refund`<br>`PATCH /api/bookings/:bookingId/cancel` |
| After a successful cancel, open the slot screen with `data.rebook` and show `data.message` (the deposit is not refunded when `depositForfeited` is true). Handle `ALREADY_STARTED`, `ALREADY_CANCELLED`, `RESCHEDULE_PENDING` from `data.error.code`. | Ready | `PATCH /api/bookings/:bookingId/cancel` |
| Booking details after a cancel: show "Deposit not refunded" for `refundStatus: NOT_REFUNDABLE`, the amount for `PENDING` / `PROCESSED`. | Ready | `GET /api/bookings/:bookingId/refund-status`<br>`GET /api/bookings/:bookingId/cancellation-details` |
| The customer cannot reschedule: show "Message the barber" (opens the booking chat) instead of a reschedule button. | Ready | `GET /api/chat/:bookingId/access` |
| Customer screen for a barber's reschedule: show old and new date and time with a countdown to the deadline (`expiresAt`: 5 minutes, or hours away for an off-peak booking) and Accept / Reject buttons. Reject must say the appointment is cancelled and the deposit refunded. | Ready | `PATCH /api/bookings/:bookingId/respond-reschedule`<br>`GET /api/bookings/:bookingId` |
| Barber: "Reschedule" action on a confirmed appointment with a date picker, a time picker and a **required reason field** (send `newDate`, `newStartTime` and `reason`; the server calculates the end). Show the server message for the refusal codes in section 6. | Ready | `PATCH /api/bookings/:bookingId/barber-reschedule` |
| Handle notification types `RESCHEDULE_REQUESTED` (open the customer screen above), `RESCHEDULE_ACCEPTED`, `RESCHEDULE_REJECTED`, `RESCHEDULE_EXPIRED`, `RESCHEDULE_FAILED`. The first has `data.proposed` and `data.expiresAt`. | Ready | `GET /api/notifications`<br>socket `new_notification` |
| Handle `RESCHEDULE_REQUEST_EXPIRED` and `RESCHEDULE_SLOT_UNAVAILABLE` on the customer's answer: show the message and reload the booking. | Ready | `PATCH /api/bookings/:bookingId/respond-reschedule` |
| Slots with `canJoinQueue: true`: show "Already in progress, join queue" and send the normal booking request. The app now hides them. | Ready | `GET /api/customer/barbers/:barberId/available-slots`<br>`POST /api/bookings` |
| Show queue position and a "Leave queue" button (`GET /api/bookings/queue`, `DELETE /api/bookings/queue/:queueId`). | Ready | `GET /api/bookings/queue`<br>`DELETE /api/bookings/queue/:queueId` |
| After leaving the queue, or on tapping a rejected, timeout or queue notification, open the slot screen using `rebook`. | Ready | `DELETE /api/bookings/queue/:queueId`<br>`GET /api/notifications`<br>`GET /api/customer/barbers/:barberId/available-slots` |
| Barber: show the server message for `ANOTHER_SERVICE_IN_PROGRESS`. | Ready | `PATCH /api/bookings/:bookingId/start` |
| Handle notification types `BOOKING_REQUEST`, `BOOKING_REJECTED`, `BOOKING_TIMEOUT`, `QUEUE_PROMOTED`, `QUEUE_SLOT_TAKEN`, `QUEUE_EXPIRED` on tap. For the last two `bookingId` is a queue id. | Ready | `GET /api/notifications`<br>socket `new_notification` |
| Handle `CUSTOMER_HAS_ACTIVE_BOOKING` (link to the current booking), `SLOT_NOT_AVAILABLE`, `START_TIME_PASSED`, `QUEUE_FULL`. | Ready | `POST /api/bookings` |
| Handle notification types `OFF_PEAK_REQUEST`, `OFF_PEAK_REJECTED`, `OFF_PEAK_CANCELLED`, `BREAK_OVER` on tap. `BREAK_OVER` must not open a booking. | Ready | `GET /api/notifications`<br>socket `new_notification` |
| Handle `OFF_PEAK_DATE_NOT_ALLOWED`, `OFF_PEAK_TOO_SOON`, `BARBER_ON_LEAVE`, `BARBER_ON_BREAK_NOW`. | Ready | `POST /api/bookings` |
