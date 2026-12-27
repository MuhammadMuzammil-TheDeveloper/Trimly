# n8n automation (Milestone 7): P4-44 and P4-43

This document explains how the two n8n tickets work together: **P4-44** (loyalty points confirmation) and **P4-43** (review request after a completed visit). Test steps are in `n8n_testing.md`.

## 1. The idea in one paragraph

The backend decides everything: whether a message is due, to whom, and what it says. n8n only answers "when and which step runs next". It never credits points, never writes message text and never sees phone numbers, amounts or review text. The phones talk to the backend only. The backend talks to n8n, and n8n calls the backend back.

## 2. The pipeline (same for both tickets)

```
Barber completes a visit
  -> backend writes an event row (collection automationevents)      [durable]
  -> backend sends it signed to n8n (webhook)                         [backend -> n8n]
  -> n8n verifies the signature and answers 202 "accepted"
  -> (P4-43 only) n8n waits until occurredAt + delayMinutes
  -> n8n calls POST /api/internal/m7/dispatch {version, eventId}      [n8n -> backend]
  -> backend rechecks the real data and creates the notification itself
  -> answer: SENT | DUPLICATE | SKIPPED | TOO_EARLY
```

Why the event is stored first: a crash or an n8n outage cannot lose the work. The event stays `PENDING` and is retried.

### Event row (`automationevents`)

| Field | Meaning |
| --- | --- |
| `eventId` | Stable id: `loyalty-credited:{bookingId}` or `visit-completed:{bookingId}`. Unique, so a repeat never creates a second event. |
| `type` | `LOYALTY_CREDITED` (P4-44), `VISIT_COMPLETED` (P4-43), `SENTIMENT_ALERT_DUE` (reserved, not n8n) |
| `occurredAt`, `delayMinutes`, `dueAt` | `dueAt = occurredAt + delayMinutes`. Loyalty: 0. Review: 120 (or `M7_REVIEW_DELAY_MINUTES`). |
| `deliveryStatus` | Backend to n8n: `PENDING`, `ACKED` (n8n accepted), `FAILED` |
| `attempts`, `nextAttemptAt`, `lastError` | Retry bookkeeping |
| `processedStatus`, `skipReason`, `notificationId`, `processedAt` | The final answer of the callback: `SENT` or `SKIPPED` |

### Security

- **Backend to n8n:** headers `x-trimly-timestamp` (ms), `x-trimly-signature` (hex HMAC-SHA256 of `<timestamp>.<raw body>` with `M7_WEBHOOK_SECRET`) and `x-trimly-shared-secret`. n8n rejects a wrong secret, a timestamp older than 5 minutes or a changed body with 401.
- **n8n to backend:** `Authorization: Bearer <M7_SERVICE_TOKEN>` plus its own timestamp and signature with `M7_CALLBACK_SECRET`. The token only works on `/api/internal/m7/dispatch`. No user token is ever used.
- The webhook body only has `version, eventId, type, bookingId, occurredAt, delayMinutes`. No contact data, text or amounts.
- The internal route is mounted before `express.json()` (it needs the raw body for the signature).

### Answers of `POST /api/internal/m7/dispatch`

| `data.status` | Meaning |
| --- | --- |
| `SENT` | The notification was created now. |
| `DUPLICATE` | Already answered or already sent (also for parallel calls). Safe to repeat. |
| `SKIPPED` + `reason` | The visit no longer qualifies. Nothing is sent. |
| `TOO_EARLY` + `dueAt` | Called before `occurredAt + delayMinutes`. The time is always the original one, never the call time. |

Errors: 401 `INVALID_SERVICE_TOKEN` / `INVALID_SIGNATURE`, 400 `VALIDATION_ERROR` / `INVALID_JSON` / `UNSUPPORTED_VERSION`, 404 `EVENT_NOT_FOUND`, 503 `AUTOMATION_NOT_CONFIGURED`, 500 `DELIVERY_FAILED` (n8n retries).

### Retries

- **Backend to n8n:** first attempt plus 3 retries (after 30 s, 2 min, 10 min). Then `deliveryStatus = FAILED` and one log line. A cron sends due events every 30 seconds. To retry a `FAILED` event by hand, set `deliveryStatus = "PENDING"`, `attempts = 0`, `nextAttemptAt = now`.
- **n8n to backend (callback):** the HTTP Request node tries 4 times (first attempt plus 3 retries, 5 seconds apart).
- **n8n accepted but never answered:** the reconcile job (every 5 minutes) sends the event again, but only when `ackedAt` and `dueAt` are both more than 10 minutes in the past. So a review request that n8n is still legitimately waiting for is never sent twice. This is safe anyway, because the callback is idempotent.
- **Reconcile of missing loyalty events:** only when `M7_RECONCILE_FROM` is set. It creates events for EARN ledger rows created after that time which have none (a crash between the points and the event). Older rows are never replayed. Empty means this extra sweep is off; new events are always created.

## 3. P4-44: loyalty points confirmation

1. `finishService` awards points as before (ledger row `earn:{bookingId}`). If points > 0 and `M7_LOYALTY_ENABLED=true`, it stores `LOYALTY_CREDITED` (delay 0) and sends it at once. Unpaid visits earn no points and store nothing.
2. n8n verifies, answers 202 and calls `/api/internal/m7/dispatch`.
3. The backend rechecks the booking (COMPLETED, remaining cash paid) and the ledger (positive EARN row of the same customer) and creates `LOYALTY_EARNED` (in-app, socket, push).

Skip reasons: `FEATURE_DISABLED`, `BOOKING_NOT_FOUND`, `BOOKING_NOT_COMPLETED`, `VISIT_UNPAID`, `NO_POINTS_CREDITED`, `CUSTOMER_MISMATCH`.

The message: title "Loyalty points added", text without numbers. `row.data = { bookingId, pointsAwarded, recipientRole: "CUSTOMER" }`. The push has a generic body and no points. With the feature on, `BOOKING_COMPLETED` says "Thank you for visiting. Your visit is completed." (the points come in their own message). With it off, the old text stays and nothing goes to n8n.

Workflow: `backend/automation/n8n/loyalty-confirmation.workflow.json`, named **Trimly - Loyalty confirmation (P4-44)**, webhook path `trimly/loyalty-earned`.

## 4. P4-43: review request after a completed visit

1. `completeService` stores `VISIT_COMPLETED` for every completed visit, paid or unpaid (a review does not need points), when `M7_REVIEW_ENABLED=true`. `delayMinutes` is `M7_REVIEW_DELAY_MINUTES` (default 120). It is sent to n8n at once.
2. n8n answers 202, then the **Wait** node holds the run until `occurredAt + delayMinutes`. This is not a fixed 120 minutes from when the webhook arrived, so a late webhook cannot move the request later. The waiting run is stored in the n8n database and survives a restart.
3. n8n calls `/api/internal/m7/dispatch`. The backend rechecks: feature on, booking exists, status COMPLETED, owner of the booking is the customer, completed less than 14 days ago, no review yet. Then it creates one `REVIEW_REQUESTED` notification.

Skip reasons: `FEATURE_DISABLED`, `BOOKING_NOT_FOUND`, `BOOKING_NOT_COMPLETED`, `CUSTOMER_MISMATCH`, `REVIEW_WINDOW_CLOSED`, `REVIEW_EXISTS`.

The notification: type `REVIEW_REQUESTED`, title "How was your visit?", text "Your visit is done. Open Trimly to rate it." (no salon, barber, code or review text). `row.data = { bookingId, branchId, recipientRole: "CUSTOMER" }`. The push body is "Open Trimly to rate your visit." and the push data has `bookingId`, `branchId`, `recipientRole`. One message per booking (unique per user, booking and type).

The review itself is unchanged: the customer has 14 days to write it and 24 hours to edit it. The notification is only a reminder; the app can already show the review option right after completion.

`GET /api/bookings/:bookingId` now also returns `completedAt`, `review`, `canReview`, `canEditReview` (same rules as the past bookings list). Nothing else in that response changed.

Workflow: `backend/automation/n8n/review-request.workflow.json`, named **Trimly - Review request (P4-43)**, webhook path `trimly/visit-completed`.

## 5. The workflows (nodes)

Both have the same shape. The review workflow adds two nodes.

| Node | What it does |
| --- | --- |
| Trimly Webhook | POST, response mode "using Respond to Webhook", raw body kept. |
| Verify backend signature | Code node. Checks the shared-secret header, a fresh timestamp (5 min) and the HMAC of `timestamp.rawBody` with `$env.TRIMLY_WEBHOOK_SECRET` (constant-time compare). |
| Signature valid? | IF node. False goes to the 401 response. |
| Respond 401 | Answers 401 `INVALID_SIGNATURE`. |
| Respond 202 accepted | Answers 202 so the backend marks the event `ACKED`. |
| Compute due time (review only) | Code node: `dueAt = occurredAt + delayMinutes`. |
| Wait until review is due (review only) | Wait node, "At specified time", `dateTime = dueAt`. A time in the past continues at once. |
| Sign callback | Code node. Builds `{"version":1,"eventId":...}` and its HMAC with `$env.TRIMLY_CALLBACK_SECRET`. |
| Call backend dispatch | HTTP Request: POST `TRIMLY_API_URL + /api/internal/m7/dispatch`, bearer `TRIMLY_SERVICE_TOKEN`, timestamp and signature headers, raw JSON body, retry 4 times, 5 s apart, timeout 10 s. |

**No n8n credentials are needed.** All secrets come from environment variables. In the editor the URL field of the last node shows `[ERROR: not accessible via UI, please run node]`; that is only the editor preview of `$env` and it works when the workflow runs.

## 6. Settings

Backend, repo-root `.env` (set by hand, then restart the backend):

| Variable | Used for |
| --- | --- |
| `M7_LOYALTY_ENABLED` | Switch for P4-44 (default false) |
| `N8N_LOYALTY_WEBHOOK_URL` | e.g. `http://localhost:5678/webhook/trimly/loyalty-earned` |
| `M7_REVIEW_ENABLED` | Switch for P4-43 (default false) |
| `N8N_REVIEW_WEBHOOK_URL` | e.g. `http://localhost:5678/webhook/trimly/visit-completed` |
| `M7_REVIEW_DELAY_MINUTES` | Default 120. Use 2 to 5 only in a labelled demo or test environment. |
| `M7_WEBHOOK_SECRET`, `M7_SHARED_SECRET` | Backend to n8n |
| `M7_CALLBACK_SECRET`, `M7_SERVICE_TOKEN` | n8n to backend |
| `M7_RECONCILE_FROM` | Optional, see "Retries" |

n8n, from `D:\n8n_project\trimly_env.bat` (not committed; start n8n with `n8n_start.bat`): `TRIMLY_API_URL`, `TRIMLY_WEBHOOK_SECRET` (= `M7_WEBHOOK_SECRET`), `TRIMLY_SHARED_SECRET`, `TRIMLY_CALLBACK_SECRET`, `TRIMLY_SERVICE_TOKEN`, `NODE_FUNCTION_ALLOW_BUILTIN=crypto`, `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`. In production use HTTPS and new secrets.

## 7. Where things must run

- Local testing: backend and n8n on the same laptop with `localhost` works. A phone only needs to reach the backend (the laptop's LAN IP).
- Backend on Render and n8n on a laptop does not work: the backend cannot reach the laptop. Both must be public (the SRS names Koyeb for n8n), with HTTPS URLs.

## 8. Known limits

- The event is written right after the visit data, not in one database transaction (the server has no replica set). Loyalty is covered by the reconcile sweep. A review request has no such sweep: if the server stops between completing the visit and writing the event, that visit gets no review request.
- Only visits completed after the switch is turned on get an event. Old visits are never replayed.
- n8n has no duplicate filter on purpose. A repeated send is harmless because the backend answers `DUPLICATE`.
- A `FAILED` event is not retried again by itself.

## 9. Code map

`config/automation.js`, `model/automationEventModel.js`, `repository/automationEventRepository.js`, `services/automation/` (signer and event service), `middleware/verifyAutomationCall.js`, `controller/automationController.js`, `route/internalAutomationRoute.js`, `validation/automation/dispatchValidation.js`, cron entries in `utils/cronJob.js`, hooks in `services/barber/barberOperationService.js`, notifications in `services/notification/notificationService.js` (`notifyLoyaltyEarned`, `notifyReviewRequested`).

Tests: `tests/unit/loyaltyAutomation.test.js` (18), `tests/unit/reviewRequestAutomation.test.js` (19).
