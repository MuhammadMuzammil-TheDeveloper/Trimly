# n8n test guide: loyalty confirmation (P4-44) and review request (P4-43)

How the flow works is in `n8n_documentation.md`. Sections 0 to 9 test P4-44; section 10 tests P4-43.

Goal: prove that a paid, completed visit produces exactly one "Loyalty points added" notification through n8n, and that nothing breaks when n8n is slow, down, or called twice.

## 0. Before you start

- MongoDB reachable, statuses seeded (`node scripts/seedStatuses.js` from `backend/`).
- Backend running from `backend/` (`npm run dev`) with `M7_LOYALTY_ENABLED=true`. Restart it after any `.env` change.
- n8n running (start it with `n8n_start.bat`, so `trimly_env.bat` is loaded) and the workflow **Trimly - Loyalty confirmation (P4-44)** is **Active** (published).
- One customer, one barber of a salon, and one booking that is `IN_PROGRESS` (barber has started the service). The booking must belong to that barber.
- Tools: PowerShell, MongoDB Compass (or mongosh), the n8n editor at `http://localhost:5678` (tab **Executions**).

The URLs below use `http://localhost:5678` for n8n and `http://localhost:5000` for the backend. Change them if yours differ.

## 1. Quick health checks

| # | Action | Expected |
|---|--------|----------|
| 1.1 | Open `http://localhost:5678/healthz` | `{"status":"ok"}` |
| 1.2 | n8n editor, the workflow shows **Active** | Toggle on, no red warning on any node |
| 1.3 | `GET http://localhost:5000/api/v1/health` | 200 |

## 2. Security checks (no booking needed)

2.1 n8n refuses an unsigned call:

```powershell
try { Invoke-RestMethod -Method Post -Uri "http://localhost:5678/webhook/trimly/loyalty-earned" -ContentType "application/json" -Body '{"eventId":"x"}' } catch { $_.Exception.Response.StatusCode.value__ }
```

Expected: `401`. In n8n **Executions** a run appears that ended at **Respond 401** (the Signature valid? node took the false branch).

2.2 The backend refuses an unsigned callback:

```powershell
try { Invoke-RestMethod -Method Post -Uri "http://localhost:5000/api/internal/m7/dispatch" -ContentType "application/json" -Body '{"version":1,"eventId":"x"}' } catch { $_.Exception.Response.StatusCode.value__ }
```

Expected: `401` (`INVALID_SERVICE_TOKEN`). A `503` means the M7 secrets are missing from the backend `.env`.

## 3. Happy path (the main test)

1. Log in as the barber and complete the booking with cash received (use your app, or `PATCH /api/bookings/<bookingId>/complete` with body `{"customerPaid": true}` and the barber's Bearer token).
2. Within about 5 seconds check, in this order:

| What | Where | Expected |
|------|-------|----------|
| Event stored | Compass, collection `automationevents` | One document, `eventId = loyalty-credited:<bookingId>`, `type = LOYALTY_CREDITED`, `delayMinutes = 0` |
| Sent to n8n | same document | `deliveryStatus = ACKED`, `attempts = 1` |
| n8n ran | n8n **Executions** | One new **Success** run. All 7 nodes executed: Webhook, Verify, Signature valid? (true), Respond 202, Sign callback, Call backend dispatch |
| Dispatch answered | last node output in n8n | `success: true`, `data.status = "SENT"` |
| Event finished | `automationevents` document | `processedStatus = SENT`, `notificationId` filled |
| Customer notified | `notifications`, or `GET /api/notifications` as the customer | One row, `type = LOYALTY_EARNED`, title "Loyalty points added", `data.pointsAwarded` = the points of the visit |
| Points unchanged by n8n | `loyaltyentries` | Exactly one `earn:<bookingId>` row (n8n never writes points) |
| Completed message | `notifications`, `type = BOOKING_COMPLETED` | Text is "Thank you for visiting. Your visit is completed." (no points in it) |
| Phone push (real phone with a token) | phone | Push "Loyalty points added", no point value in the text |

## 4. No duplicates

4.1 Complete the same booking again (same request as step 3.1).
Expected: no new event, no new notification (the visit is already completed or the ledger row already exists).

4.2 Force a second delivery of the same event. In Compass set on that `automationevents` document: `deliveryStatus = "PENDING"`, `nextAttemptAt = now`. Wait up to 30 seconds.
Expected: n8n runs once more and the dispatch answer is `DUPLICATE`. The `notifications` collection still has exactly one `LOYALTY_EARNED` row for the booking.

## 5. n8n is down

1. Stop n8n (close its window).
2. Complete a new paid booking.
3. Expected in `automationevents`: `deliveryStatus = PENDING`, `attempts` goes 1, then 2, 3, 4 with growing gaps (30 s, 2 min, 10 min), `lastError` filled. The booking itself is completed normally and the barber sees no error.
4. Start n8n again within about 12 minutes.
5. Expected: at the next retry the event becomes `ACKED`, then `processedStatus = SENT`, and the customer gets the notification.
6. If n8n stays down for the whole retry window the event ends as `deliveryStatus = FAILED`. Check the backend log for the failure. (Known limit: a FAILED event is not retried again by itself. To resend, set `deliveryStatus = "PENDING"`, `attempts = 0`, `nextAttemptAt = now` on the document.)

## 6. Cases that must send nothing

| Case | How | Expected |
|------|-----|----------|
| Unpaid visit | Complete with `{"customerPaid": false}` | No `automationevents` row, no `LOYALTY_EARNED` |
| Feature off | Set `M7_LOYALTY_ENABLED=false`, restart backend, complete a paid booking | No event. The completed message has the old text with the points |
| Booking no longer completed | Change the booking status in Compass to cancelled, then reset the event to `PENDING` | n8n runs, dispatch answers `SKIPPED` with `reason = BOOKING_NOT_COMPLETED`, no notification |

## 7. If something does not work

| Symptom | Likely cause and fix |
|---------|----------------------|
| Event stays `PENDING`, `lastError` = `N8N_HTTP_404` | The workflow is not Active, or the webhook URL in the backend env is the `/webhook-test/` URL. It must be `/webhook/trimly/loyalty-earned` |
| `lastError` = connection error | n8n is not running, or the backend cannot reach the URL (see section 8) |
| n8n run ends at **Respond 401** for a real event | Secrets differ between backend `.env` and `trimly_env.bat` (`M7_WEBHOOK_SECRET` vs `TRIMLY_WEBHOOK_SECRET`, `M7_SHARED_SECRET` vs `TRIMLY_SHARED_SECRET`), or the PC clock is wrong by more than 5 minutes |
| Code node error `crypto` or `$env` | `NODE_FUNCTION_ALLOW_BUILTIN=crypto` and `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` were not loaded. Start n8n only through `n8n_start.bat` |
| Code node error about the binary or raw body | The Webhook node must keep the option **Raw Body** on. Open the failed run and read the error of the Verify node |
| Last node returns 401 | `M7_SERVICE_TOKEN` or `M7_CALLBACK_SECRET` differ from `TRIMLY_SERVICE_TOKEN` or `TRIMLY_CALLBACK_SECRET` |
| Last node returns 503 | The backend `.env` has no M7 secrets, or the backend was not restarted |
| Dispatch answers `TOO_EARLY` | Only for events with a delay (P4-43). Not expected for loyalty |

## 8. Where n8n and the backend must be able to reach each other

The backend calls n8n (`N8N_LOYALTY_WEBHOOK_URL`), and n8n calls the backend (`TRIMLY_API_URL`). Phones only talk to the backend.

- Everything on one laptop (current setup): both URLs use `localhost`. A booking made from any phone works, as long as the phone reaches the backend and the backend and n8n run on that laptop.
- Backend deployed (for example Render) and n8n on the laptop: this does not work. The backend cannot reach `localhost` of your laptop. n8n must be hosted publicly too (the SRS names Koyeb), and both URLs must be public HTTPS addresses.
- For the demo, either keep both on the laptop, or deploy both.

## 9. Result to record

Write down for each section: passed or failed, the n8n execution id, and the `eventId`. Attach a screenshot of the n8n Executions list showing the successful run and the `LOYALTY_EARNED` notification in the app for the report (ticket P4-44, checklist: signed webhook, no duplicate messages).


## 10. Review request (P4-43)

Same pipeline as loyalty, with a 120 minute wait. Use a short delay while testing.

**Setup (you set these yourself):** `M7_REVIEW_ENABLED=true`, `N8N_REVIEW_WEBHOOK_URL=http://localhost:5678/webhook/trimly/visit-completed`, and for testing `M7_REVIEW_DELAY_MINUTES=2`. Restart the backend. Import and publish **Trimly - Review request (P4-43)** (file `backend/automation/n8n/review-request.workflow.json`). It uses the same n8n secrets as the loyalty workflow.

**Test A: happy path.**
1. Complete an IN_PROGRESS booking (`PATCH /api/bookings/:bookingId/complete`, `{"customerPaid": false}` also works).
2. `automationevents` has `visit-completed:{bookingId}` with `type VISIT_COMPLETED`, `delayMinutes 2`, `dueAt` two minutes after `occurredAt`, `deliveryStatus ACKED`.
3. n8n Executions: the run is **Waiting** (not finished) until `dueAt`.
4. At `dueAt` the run finishes, the event shows `processedStatus SENT`, and the customer has one `REVIEW_REQUESTED` notification (generic text, `data.bookingId`, `data.branchId`). Nothing arrives before `dueAt`.
5. `GET /api/bookings/:bookingId` (as the customer) shows `canReview: true`, `review: null`.

**Test B: no duplicate.** Restart n8n while a run is waiting. The run continues after the restart, and still only one notification exists.

**Test C: skip cases** (wait until due, then check `skipReason`): the customer already wrote a review (`REVIEW_EXISTS`), the booking is no longer completed (`BOOKING_NOT_COMPLETED`), the visit is older than 14 days (`REVIEW_WINDOW_CLOSED`), the switch is off (`FEATURE_DISABLED`). No notification in any of these.

**Test D: n8n down at completion.** Stop n8n, complete a visit. The completion still succeeds; the event stays PENDING and is retried after 30 s, 2 min and 10 min. Start n8n again before the last retry and it is delivered (the wait still ends at the original `dueAt`).

**Test E: production delay.** Set `M7_REVIEW_DELAY_MINUTES` back to 120 (or remove it) before the demo.
