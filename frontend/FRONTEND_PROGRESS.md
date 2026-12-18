# Trimly frontend progress

Updated 18 December 2026 · Milestone 5 · Reviewed against main at `7881117` and the accompanying P4-31 changes.

**Current priority** — Test customer rewards with paid and unpaid bookings. Test Staff with two approved salons. Keep schedule changes, leave updates and full barber history on hold until the backend fixes below land.

## Start a ticket here

1. Read [project guidance](../CLAUDE.md), [the team report](../TRIMLY_PROGRESS_REPORT.md) and this page. Check the branch, working tree and current main revision. Record any overlapping work before editing. Preserve local settings in `frontend/src/constants/config.js` and keep that file out of commits.
2. Read the relevant [booking phases](../backend/documentation/bookingDocumentation.md), [customer API guide](../backend/documentation/M5_CUSTOMER_BACKEND_GUIDE.md), [salon registration guide](../backend/documentation/SALON_REGISTRATION_BACKEND_GUIDE.md), [owner notes](OWNER_MODULE_NOTES.md), [UI guidance](../.claude/skills/SKILL.md) and [team test plan](../backend/utils/Milestone5Testing.md).
3. Verify the route, validator, controller, service, repository filter and response against the actual revision. Follow the implemented backend rules. Document mismatches for the backend team. Never infer that an older branch, a closed ticket or a guide's example matches main.
4. Work on the selected ticket. Reuse the existing navigator, components, services, stores and utilities. Do not bring in the entire old milestone branch. Leave commits and pushes to Hassan.
5. Update the relevant row, blockers and verification evidence below in the same change. Include the backend revision checked, affected roles and endpoints, test commands and any remaining phone checks. Separate local work from work confirmed on GitHub.

## Milestone 5 snapshot

| Area | Evidence and next action |
| --- | --- |
| Owner salon onboarding | On main since `9aee24b`. Applications, location, photos, draft recovery and approval gate. Metro development enables `salonOnboarding` by default. Verify upload, reject, resubmit, approve and customer discovery on staging. |
| P4-26/27 · Barber and availability | Booking actions and service timing are in the Phase 10 integration. Recheck customer slots, barber timeline, breaks, off-peak requests, queue promotion and leave against the latest backend on two phones. |
| **P4-28 · Staff** | `7881117` connects salon selection, server search and paging, add, detail, schedule reads, scoped upcoming visits, substitution, salon cancellation and guarded removal. Partial until the blockers below are resolved. |
| P4-29 · Pricing | `dcd057a` connected per-salon service lists, categories, validation and price history. Test a newly approved salon with no categories and verify existing bookings retain their original price. |
| P4-30 · Reviews | `3e2b9ef` includes create and edit, customer history, salon and barber review lists and owner feed. Use the booking's server-provided review permissions. Verify the server's creation and edit windows with test data. |
| **P4-31 · Loyalty** | Customer Profile now reads balance, bonus progress and history in this change. Redemption remains disabled. The quote service returns 409 for positive `redeemPoints`. |
| P4-32 · Chat | Customer–barber chat is the agreed scope. Check Upcoming and Completed tabs, unread counts and chat ownership after a substitution. Owner–customer chat is outside this scope. |
| P4-33 · Booking changes | Reconcile customer cancellation, queue, rebooking and new-time proposals with phases 7–11 before sign-off. The Phase 8 customer cancellation policy and the Phase 11 salon cancellation policy differ. |
| P4-34/35 · Notifications | `f2d0730` integrates the Phase 10 notification flow. Verify push delivery, tap routing, duplicate handling, account switching and the customer reminder in a development build. Android export alone cannot verify push. |

The customer guide describes a different branch. Its older Rewards implementation depends on helpers absent from main. Its review checklist predates P4-30. Use its API examples alongside current code.

## P4-31 · Customer loyalty

This change adds a read-only balance to Customer → Profile and opens the points history in a modal. Balance refreshes on Profile focus and when opening Rewards. The modal's refresh button reloads the summary and returns to the newest page. An unavailable balance, a verified zero and an empty history are different states.

- `GET /api/customer/me/loyalty` supplies balance, completedCount, visitsUntilBonus and optional nextExpiryAt. Completed count means visits credited by the ledger. A legacy balance can exist before the first history row.
- `GET /api/customer/me/loyalty/history?page=1&limit=10` supplies newest-first activity, signed points, reasons, balanceAfter and pagination. Dates use Karachi time. Only the server determines awards and balances.
- The current [completion service](../backend/services/barber/barberOperationService.js) uses `customerPaid`. This supersedes the older customer guide's body-free example. Unpaid completions earn nothing. The [loyalty service](../backend/services/customer/loyaltyService.js) awards one point per full Rs 100 plus 20 on every fifth credited visit.
- Redemption stays out of this change. Recheck positive-point quotes, booking validation, debits, reversals, duplicate protection and payment totals with the backend team before adding a spending control.

**Verification against 7881117** — All 296 frontend tests passed including 25 loyalty cases. Android export passed. A separate local probe exercised 12 reads through the customer controllers and loyalty code, using actual barber completion logic and simulated repositories, notifications and payments. A starting balance of 9 plus five Rs 850 visits yielded 69 points. Two simultaneous completion calls for the fifth booking produced one award of 28. No live server or phone was used.

**Staging checks for Customer and Barber**

- [ ] Open a new account and check zero points and empty history. Verify a returning customer with an opening balance.
- [ ] Complete a paid booking, return to Profile and check one new entry. Confirm the fifth-visit bonus and unchanged balance after an unpaid visit.
- [ ] With more than ten entries, check both pages, refresh, Android Back, offline retry and switching accounts during a request.

## P4-28 integration map

All paths below are relative to `/api/owner`. Load `GET /salons` first. A single approved salon is selected automatically. With several, the owner chooses one. All staff requests carry the selected `branchId` in the GET query or the write body. A barber profile ID and a barber user ID are different.

| Operation | Route and behavior |
| --- | --- |
| Find staff | `GET /barbers` with page, limit and search. Search runs on the server. An empty page and a failed request have distinct states. |
| Add | `POST /barbers/add` with an existing barber account's local 11-digit phone string. Normalize the Pakistani +92 form before sending. |
| Details and schedule | `GET /barbers/:barberProfileId` and `GET /barbers/:barberProfileId/schedule`. View saved hours only. |
| Remove | `PATCH /barbers/:barberProfileId/remove` with a reason. On `409 BARBER_HAS_UPCOMING_BOOKINGS`, show the count and offer the filtered list. Removal always requires a separate confirmation after the visits are resolved. |
| Upcoming paid visits | `GET /bookings/needs-substitute` lists affected visits across the selected salon. With `barberProfileId` it returns that barber's upcoming paid visits. Display Karachi time and a booking reference. Do not display the customer's appointment code. |
| Reassign | `GET /bookings/:bookingId/substitute-options` supplies ranked options, reasons and availability. Confirm and recheck the slot and assignment before `PATCH /bookings/substitute` with bookingId, substituteBarberProfileId and reason. Verify the same booking, time, assigned barber and confirmed status. |
| Salon cancellation | Confirm the reason and full deposit refund, then `PATCH /bookings/:bookingId/cancel`. Require the same booking, CANCELLED and matching refundedAmount. A recorded refund does not verify an external transfer. |

## P4-28 backend handoff

1. **Full history can cross salon boundaries.** In [getBarberBookings](../backend/services/owner/ownerSalonBarberService.js) the ownership check covers the barber's current salon. [findBookingsByBarberPaginated](../backend/repository/bookingRepository.js) then filters by barber user ID without branchId. The returned rows omit branchId. Scope both the count and the records to the verified salon and omit appointment codes from owner responses. Test a barber who moved from salon A to B. B must never see A's customers or totals. Until fixed, Staff uses only the branch-filtered upcoming endpoint. The frontend cannot secure the older API.
2. **Schedule and leave writes fail validation.** The [owner controller](../backend/controller/ownerController.js) reads branchId from the body. [Initial schedule](../backend/validation/schedule/ownerScheduleValidation.js) and [schedule edits and leave](../backend/validation/owner/barberManagementValidation.js) reject that field. Require a valid branchId in all three schemas and retain ownership checks. Test POST and PUT on `/barbers/:barberProfileId/schedule` and PATCH on `/barbers/:barberProfileId/unavailability` with own and foreign salons. The booking guide currently labels leave as POST. After the fix, verify initial setup and delayed edits separately before enabling the editor, then wire leave and affected visits.
3. **Confirm the staff application scope.** Owner notes mention pending applications and approve or decline actions. Current staff routes add an existing barber by phone. A schedule approval route does not establish a staff application workflow. Confirm that requirement before adding controls.
4. **Concurrent updates need server protection.** The UI rechecks availability before a write. The current update helper matches booking ID and status. Two replacements can both target a CONFIRMED booking. Test competing assignments and consider matching the expected prior barber in the server update. A lost response must be reconciled by refreshing.

## P4-28 verification and remaining live work

In an isolated checkout of `3e2b9ef` with the P4-28 changes, 271 frontend tests passed, including 36 Staff cases. Android export succeeded. A separate local probe exercised 11 calls through the real owner controllers and services with simulated dependencies, and reproduced the three validation failures. No phone, live server, real database or payment transfer was tested.

From the repository root in Windows CMD, rerun the checked suites and export with installed dependencies.

```bat
cd frontend
node --test tests/loyalty.test.cjs tests/ownerStaff.test.cjs tests/salonOnboarding.test.cjs tests/notificationDelivery.test.cjs tests/ownerPricing.test.cjs tests/reviews.test.cjs
npx --no-install expo export --platform android --output-dir "%TEMP%\trimly-staff-%RANDOM%"
cd ..
```

Use staging accounts and disposable bookings only.

- [ ] Switch between two approved salons during search. Confirm names, page totals and selected salon remain aligned. Retry failed loads.
- [ ] Add an existing barber, view their actual hours, then check that the correct salon and barber reach Statistics.
- [ ] Try removing a barber with upcoming paid visits. Confirm the server blocks removal. Open the affected list and select an available substitute. Check the same booking, deposit and time on both phones and verify chat access moves to the new barber.
- [ ] On a separate test visit, cancel as the salon. Confirm the recorded full refund and customer notification. Reopen Staff and explicitly remove the barber once eligible.
- [ ] Disconnect during a write. Refresh before retrying. Switch account or salon during a confirmation and verify no stale write or cross-account content.
