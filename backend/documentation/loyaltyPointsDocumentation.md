# Loyalty Points: Earning, Spending and Frontend Testing

Phase 13 (18 Dec 2026). Covers P4-31 / Milestone 5 redemption. Earning, balance and history existed before; **spending points on a booking** is new.

Sections: 1 Frontend testing, 2 Bug fixes, 3 New implementation.

---

## 1. Frontend testing

All requests use a customer token unless noted. `{{date}}` must be a future time in the barber's working hours.

### 1.1 Setup
1. Give the test customer points: Complete 5 paid visits, or set `loyaltyPoints: 800` on the user in the database for a quick test (an opening-balance ledger row is written the first time the points are read or spent).
2. Redemption can be turned off without a deploy: `LOYALTY_REDEMPTION_ENABLED=false` (default is on).

### 1.2 Test sequence

| # | Request | Expect |
| --- | --- | --- |
| 1 | `GET /api/customer/me/loyalty` | `balance: 800`, `redeemablePoints: 800`, `nextExpiryAt: null` |
| 2 | `POST /api/bookings/quote` `{barberProfileId, serviceIds, date, startTime, redeemPoints: 200}` on a PKR 1,000 service | 200. `discountAmount: 100`, `totalAmount: 900`, `depositAmount: 270`, `quoteId`, `expiresAt` in 5 minutes. Balance is still 800. |
| 3 | same with `redeemPoints: 150` | 400 `INVALID_POINTS_INCREMENT` |
| 4 | same with `redeemPoints: 700` | 409 `POINTS_EXCEED_DISCOUNT_CAP` (the most is 600 on PKR 1,000) |
| 5 | same without `date`/`startTime` | 400 `QUOTE_TIME_REQUIRED` |
| 6 | customer with less than 200 points asks for 200 | 409 `INSUFFICIENT_POINTS` |
| 7 | `POST /api/bookings` with the same selection plus `quoteId` and `redeemPoints: 200` | 201. `subtotal: 1000`, `discountAmount: 100`, `pointsToRedeem: 200`, `totalAmount: 900`, `depositAmount: 270`. **Balance is still 800.** |
| 8 | Barber accepts, then customer `POST /api/bookings/:id/pay` | Deposit is 270. Balance is now 600. History shows a `REDEEM` row of `-200`. |
| 9 | Repeat step 8 pay | No second debit (balance stays 600). |
| 10 | Barber start, then complete | Remaining cash is 630. Points earned on PKR 900 (9 points). |
| 11 | Wait 5+ minutes after step 2, then `POST /api/bookings` with that `quoteId` | 409 `QUOTE_EXPIRED` |
| 12 | Send the same `quoteId` a second time | 409 `QUOTE_ALREADY_USED` |
| 13 | Change the time or services after quoting, then book | 409 `QUOTE_MISMATCH` or `PRICE_CHANGED` |
| 14 | Send `quoteId` without `redeemPoints` | 400 `VALIDATION_ERROR` |
| 15 | Request with points when the slot is taken (would join a queue) | 409 `REDEMPTION_NOT_AVAILABLE_IN_QUEUE`; retry without points to queue |
| 16 | Off-peak booking with points | Points are taken at once (payment is at booking time). Barber rejects: points come back and a `ADJUST` row appears. |
| 17 | Cancel a paid booking as the customer (late or normal) | Deposit is forfeited, **points are not returned**. |
| 18 | Owner cancels, or the barber's new time is rejected | Deposit refunded, **points are returned**. |

### 1.3 Screens to check
- Points screen: `redeemablePoints` is the number the stepper may go up to (blocks of 100). Use the quote for the exact limit of the current bill.
- Payment screen: show `subtotal`, `discountAmount`, `totalAmount`, `depositAmount`. Every booking read (list, detail, request, cancellation details) now carries `subtotal`, `discountAmount`, `pointsRedeemed`. `totalAmount` is **already the price after the discount**.
- Show the quote expiry countdown. On `QUOTE_EXPIRED` call the quote again.

---

## 2. Bug fixes

| Problem | Fix |
| --- | --- |
| The quote ignored who was asking, so it could not know the customer's balance. | `POST /api/bookings/quote` now uses the signed-in customer. |
| `redeemablePoints` was always `0`. | It is the balance rounded down to blocks of 100 (0 when redemption is off). |
| Any `redeemPoints` above 0 gave a blanket 409 and `quoteId` was always `null`. | A real, stored, single-use quote is returned. |
| No `REDEEM` rows were ever created. | Spending writes one `REDEEM` row per booking (`redeem:<bookingId>`). |
| `awardVisitPoints` set the cached balance from a full recount, which could overwrite a spend happening at the same time. | A new award is added with `$inc` instead. |
| Controllers hid typed errors (code and status) behind a 500 on create and pay. | Errors with a status and code are returned in the standard envelope. |

---

## 3. New implementation

### 3.1 Rules (`config/loyaltyRules.js`, one place)
- 100 points = PKR 50. Points are spent in **blocks of 100**.
- The discount is at most **30% of the bill before the discount** (PKR 1,000 allows 600 points = PKR 300).
- The deposit (30%) is calculated on the **discounted** total. Cash at completion is `totalAmount - depositAmount`.
- Points **do not expire**. `nextExpiryAt` is always `null`, no `EXPIRE` rows are written.
- Earning is unchanged: 1 point per PKR 100, +20 on every 5th visit, now on the final discounted `totalAmount`.
- Policy version `BR-5/1` is stored with every quote.

### 3.2 Flow
1. **Quote** `POST /api/bookings/quote` with `redeemPoints > 0`, `date` and `startTime`. Stored in `loyaltyquotes`: bound to the customer, barber, services and prices, date and time. Valid 5 minutes, single use. Nothing is spent.
2. **Create** `POST /api/bookings` or `/off-peak` with `quoteId` and `redeemPoints` (both or neither). The server rechecks the quote, price, rules and balance; it never trusts a client discount. The quote is consumed atomically, and released again if the booking could not be created.
3. **Spend** at the moment the deposit is paid: timer flow in `payDeposit` (after the booking is confirmed, before the charge), off-peak at booking creation together with the payment. The balance is reduced with one conditional update (`loyaltyPoints >= points`), so two requests cannot spend the same points. If the payment then fails, the points are returned and the booking goes back as before.
4. **Restore** when the deposit is refunded, once only (`restore:<bookingId>`, an `ADJUST` row): barber rejects an off-peak booking, off-peak timeout cron, owner cancel, auto-cancel of an unassigned booking, customer rejects a barber reschedule, customer cancel after a substitution (refunded), and a failed payment.
5. **Not restored** when the deposit is forfeited (customer cancel, no-show).

### 3.3 New booking fields
`subtotalAmount`, `loyaltyDiscountAmount`, `loyaltyPointsRedeemed`, `loyaltyQuoteId`. Old bookings have none of them and read as `discountAmount: 0`.

### 3.4 Error codes (all in `{ success:false, error:{ code, message } }`)

| Status | Code | Meaning / app action |
| --- | --- | --- |
| 409 | `QUOTE_EXPIRED` | Quote older than 5 minutes. Ask for a new quote. |
| 409 | `INSUFFICIENT_POINTS` | Balance too low (also if spent elsewhere before payment). Refresh balance. |
| 409 | `QUOTE_ALREADY_USED` | Quote was used. New quote. |
| 409 | `QUOTE_INVALID` | Unknown quote, or not this customer's. New quote. |
| 409 | `QUOTE_MISMATCH` | Different points, time, barber or services. New quote. |
| 409 | `PRICE_CHANGED` | A service price changed. New quote. |
| 409 | `POINTS_EXCEED_DISCOUNT_CAP` | Above 30% of the bill. Lower the points. |
| 409 | `REDEMPTION_UNAVAILABLE` | Switched off by the server. |
| 409 | `REDEMPTION_NOT_AVAILABLE_IN_QUEUE` | Slot is taken. Request without points. |
| 400 | `INVALID_POINTS_INCREMENT`, `INVALID_POINTS` | Not a whole block of 100. |
| 400 | `QUOTE_TIME_REQUIRED`, `START_TIME_PASSED` | Quote needs a future date and start time. |

`QUOTE_EXPIRED` and `INSUFFICIENT_POINTS` are the ones named in the P4-31 prompt; the rest are new.

### 3.5 Files
`config/loyaltyRules.js`, `model/loyaltyQuoteModel.js`, `repository/loyaltyQuoteRepository.js`, `repository/loyaltyRepository.js` (conditional debit, credit), `services/customer/loyaltyService.js` (quote, check, consume, redeem, restore), `services/booking/bookingQuoteService.js`, `requestBookingService.js`, `offPeakBookingService.js`, `bookingActionService.js`, `cancelBookingService.js`, `unassignedBookingService.js`, `barberRescheduleService.js`, `utils/cronJob.js`, booking read views, `tests/unit/loyaltyRedemption.test.js` (25 tests).

### 3.6 Database notes
- New collection `loyaltyquotes`, auto-deleted a day after expiry (TTL index). Rollback: ignore the collection; the new booking fields are optional.
- The ledger (`loyaltyentries`) stays the source of truth; `User.loyaltyPoints` is the fast cache.

### 3.7 Decisions and limits
- No expiry of points (decided with Ali).
- Points are not returned on a **forfeited** deposit.
- Earned points are not reversed on a refund: nothing sets a refund to `PROCESSED` yet (payments are mock). Revisit with the real gateway.
- Redemption with a queued request is refused, not queued, so no points are held for a request that may never run.
- Muzammil's `discountPercentage` is still **not applied** to prices and does not stack with points.
- Locks are per process (single server), as for the rest of booking.

### 3.8 Checklist for Hassan (frontend not changed by backend)
- Send `date` and `startTime` when asking for a points quote.
- Send `quoteId` + `redeemPoints` together on create; handle every code in 3.4.
- Do not enable `redemption` in the feature flag until the screens above are tested.
- Read `totalAmount` as the discounted price.
