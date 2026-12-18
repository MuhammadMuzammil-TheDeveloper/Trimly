# Trimly --- Development Progress Report

**Report date:** 14 November 2026\
**Project:** Trimly\
**Scope:** Frontend progress, backend dependencies, and outstanding work

> **Important note:** This report organizes the progress established in
> the recent development discussion. The original four milestone titles
> and their exact task lists have not yet been recovered. The sections
> below are therefore progress areas, not a claim that these are the
> original milestone names. No overall completion percentage is assigned
> until the original milestone scope and task weights are confirmed.

------------------------------------------------------------------------

## 1. Project overview

Trimly is a salon discovery and appointment-booking application with
role-based experiences for:

-   Customer
-   Barber
-   Salon Owner

The current development focus has been the customer-facing frontend,
authentication, navigation, profile management, and booking flow.

**Development constraint:** Frontend work should integrate with the
existing backend APIs. Backend files are reference material for
understanding API contracts and are not to be modified as part of this
frontend work.

## 2. Progress summary

  -----------------------------------------------------------------------
  Area                                Current assessment
  ----------------------------------- -----------------------------------
  Authentication and role-based       Core implementation is in place;
  navigation                          full role-by-role testing remains

  Customer profile and navigation     Screens and navigation are
                                      implemented; API testing and UI
                                      refinement remain

  Salon discovery and booking         Main screens and booking service
                                      exist; live discovery and
                                      end-to-end booking integration
                                      remain

  Salon Owner and Barber ecosystem    Owner-management functionality is
                                      not exposed in the backend routes
                                      reviewed; implementation is
                                      outstanding or dependent on backend
                                      work
  -----------------------------------------------------------------------

These are qualitative assessments, not weighted completion percentages.

------------------------------------------------------------------------

## 3. Progress by development area

### Area 1 --- Authentication and user management

**Goal:** Provide authentication through the backend and route users to
the correct experience based on their role.

  -----------------------------------------------------------------------
  Task                    Status                  Notes
  ----------------------- ----------------------- -----------------------
  Frontend/backend API    Implemented             Axios API service is in
  connection                                      place

  Login integration       Implemented; customer   Customer successfully
                          login tested            logged in during the
                                                  latest test

  Registration            Implemented             Full testing across
  integration                                     roles remains

  Secure token storage    Implemented             Expo SecureStore is
                                                  used

  Session restoration     Implemented             Auth state restoration
                                                  is part of the app flow

  Role-based navigation   Implemented             Customer, Barber, and
                                                  Salon Owner routing is
                                                  established in the
                                                  frontend

  OTP registration        Needs verification      End-to-end OTP
                                                  registration still
                                                  needs testing

  Full authentication     Pending                 Test Customer, Barber,
  testing across roles                            and Salon Owner
                                                  accounts
  -----------------------------------------------------------------------

**Assessment:** The authentication foundation is in place. A customer
login was successfully tested, but the complete authentication lifecycle
and all roles still need verification.

### Area 2 --- Customer profile and navigation

**Goal:** Establish the customer application structure, profile
experience, and profile editing.

The customer bottom navigation contains four tabs:

1.  Explore
2.  Bookings
3.  Inbox
4.  Profile

  -----------------------------------------------------------------------
  Task                    Status                  Notes
  ----------------------- ----------------------- -----------------------
  Four-tab customer       Implemented             All four tabs are
  navigation                                      present

  Customer profile screen Implemented             UI exists; needs review
                                                  and refinement

  Edit customer profile   Implemented             UI and API integration
  screen                                          need testing

  Profile                 Needs testing           Verify against the live
  retrieval/update                                backend

  Profile photo           Needs testing           Verify upload and
  upload/delete                                   delete flows

  Inbox functionality     Pending                 Current experience is a
                                                  placeholder

  Final customer UI       Pending                 User has indicated the
  refinement                                      current UI does not yet
                                                  match the desired
                                                  design
  -----------------------------------------------------------------------

**Assessment:** Navigation and profile screens exist. The customer UI is
not considered final, and profile functionality still needs
real-device/API testing.

### Area 3 --- Salon discovery and booking

**Goal:** Allow customers to discover salons, search, view salon
details, select services, and book appointments.

  -----------------------------------------------------------------------
  Task                    Status                  Notes
  ----------------------- ----------------------- -----------------------
  Explore screen          Implemented             Screen exists

  Search screen UI        Implemented             Search is not yet
                                                  confirmed functional

  Salon details screen    Implemented             Screen exists

  Booking details screen  Implemented             Screen exists

  Booking review screen   Implemented             Screen exists

  Booking API service     Implemented             Existing frontend
                                                  service includes
                                                  barber, availability,
                                                  and booking-list
                                                  requests

  Upcoming/past bookings  Implemented             Needs testing against
  screen                                          real booking data

  Live salon cards        Pending integration     Explore is not yet
                                                  showing salon data as
                                                  expected

  Functional salon search Pending                 Search bar currently
                          integration/testing     appears non-functional

  Nearby salon discovery  Pending integration     Backend has a
                                                  nearby-salons route

  Map and salon markers   Pending                 Depends on usable
                                                  branch coordinates and
                                                  nearby-salon data

  Complete booking        Blocked by API contract Current booking
  creation                limitation              creation service
                                                  accepts one
                                                  `serviceId`; intended
                                                  multi-service booking
                                                  requires backend
                                                  support

  End-to-end booking test Pending                 Complete after API
                                                  contract is ready
  -----------------------------------------------------------------------

#### Known booking API dependency

The booking implementation reviewed accepts a single `serviceId` in the
booking creation service. The intended customer experience needs to
support multiple selected services. The booking model stores a services
array, but the service logic reviewed handles one service.

**Agreed next step:** Ask the backend team to update the booking API
contract to accept multiple service IDs and calculate combined duration
and price. Do not complete the frontend multi-service booking
integration until the updated contract is available.

**Assessment:** The frontend screens and service foundation exist, but
customer discovery and the complete booking journey are not yet working
end to end.

### Area 4 --- Salon Owner and Barber ecosystem

**Goal:** Allow salon owners to register salons and branches, provide
accurate locations, configure services and operating hours, and manage
barbers.

The backend files reviewed so far show these mounted route groups:

-   `/api/customer`
-   `/api/bookings`
-   `/auth`

The customer route includes salon discovery endpoints, including:

-   `GET /api/customer/salons`
-   `GET /api/customer/salons/search`
-   `GET /api/customer/salons/filter/area`
-   `GET /api/customer/salons/nearby`
-   `GET /api/customer/salons/:branchId`
-   `GET /api/customer/salons/:branchId/services`
-   `GET /api/customer/salons/:branchId/barbers`
-   `GET /api/customer/salons/:branchId/opening-hours`

However, the route files and app mounting reviewed do not expose a
separate Salon Owner management route or the salon/branch creation
operations needed for owner onboarding. This is based on the files
inspected so far; it should not be treated as proof that no related code
exists anywhere else in the repository.

  -----------------------------------------------------------------------
  Task                    Status                  Notes
  ----------------------- ----------------------- -----------------------
  Salon Owner role in     Implemented in frontend Role exists in the
  authentication flow     foundation; needs       auth/navigation flow
                          testing                 

  Salon registration      Not available in        Requires backend API
                          reviewed API routes     contract

  Branch                  Not available in        Requires backend API
  creation/management     reviewed API routes     contract

  Branch address and      Not available in        Needed for map and
  coordinates             reviewed API routes     nearby discovery

  Service management      Not available as owner  Customer-facing service
                          operations in reviewed  reads exist
                          routes                  

  Barber management       Not available as owner  Customer-facing barber
                          operations in reviewed  reads exist
                          routes                  

  Operating-hours         Not available as owner  Customer-facing
  management              operations in reviewed  opening-hours read
                          routes                  exists

  Owner dashboard         Not implemented         Depends on owner
                                                  workflows and APIs
  -----------------------------------------------------------------------

**Assessment:** Owner-management functionality is not exposed in the
backend routes reviewed. Coordinate with the backend team before
building frontend forms that need to create or manage salon data.

------------------------------------------------------------------------

## 4. Confirmed achievements

The following work has been established in the development history:

-   Connected the frontend to the backend API.
-   Implemented the authentication foundation and role-based navigation.
-   Implemented secure token storage and session restoration.
-   Successfully logged in as a Customer during real-device testing.
-   Established the four-tab customer navigation: Explore, Bookings,
    Inbox, and Profile.
-   Implemented customer profile and edit-profile screens.
-   Implemented the main Explore, Search, Salon Details, Booking
    Details, and Booking Review screens.
-   Created the frontend booking service.
-   Implemented the upcoming/past bookings screen.
-   Inspected the customer and booking API contracts and identified
    integration dependencies.

## 5. Outstanding work and dependencies

### Frontend

-   Test authentication and OTP flows across all supported roles.
-   Test customer profile retrieval, updates, and photo operations.
-   Refine the customer UI to match the intended design.
-   Connect Explore to real salon data.
-   Make search and filtering functional using the existing APIs.
-   Integrate nearby salon discovery and map markers once coordinates
    are available.
-   Test upcoming and past bookings against real backend responses.
-   Complete booking creation after the multi-service API contract is
    updated.
-   Implement Inbox functionality.
-   Perform end-to-end customer journey testing.

### Backend team dependencies

Based on the reviewed route setup, coordinate with the backend team on:

-   Salon Owner management routes and controllers.
-   Salon registration and profile management.
-   Branch creation and management.
-   Branch address and latitude/longitude.
-   Service management and pricing.
-   Barber management and branch assignment.
-   Operating-hours management.
-   Multi-service booking creation and combined availability/duration
    calculations.

The frontend should consume the agreed API contracts; this report does
not propose modifying backend files from the frontend workstream.

------------------------------------------------------------------------

## 6. Recommended next steps

1.  **Recover and confirm the original four milestones.** Map the tasks
    in this report to the original milestone names and acceptance
    criteria.
2.  **Coordinate backend contracts.** Confirm the Salon Owner APIs and
    the multi-service booking update with the backend team.
3.  **Continue customer discovery integration.** Inspect the actual
    salon-list, search, and nearby API response formats, then connect
    the Explore and Search screens.
4.  **Test customer bookings.** Validate the upcoming/past screens and
    complete booking creation once the API contract supports the
    required service selection.
5.  **Complete end-to-end testing.** Verify each role and the customer
    journey on the development build.

## 7. Completion percentage

**Overall percentage: Not yet calculated.**

A reliable percentage requires the original four milestone definitions,
their individual goals, and (if tasks have different importance) agreed
task weights. Assigning a percentage from the current partial history
would risk overstating or understating progress.

Once the original milestone list is added, use this report as the
working progress tracker and update each task's status as development
continues.

------------------------------------------------------------------------

## Milestone M6 · AI features (P4-36 to P4-39)

| Ticket | Title | Backend | Frontend |
| --- | --- | --- | --- |
| P4-36 | Barber and service recommendations | Done | Pending |
| P4-37 | Smart slot suggestions from booking density | Done | Pending |
| P4-38 | No-show risk score (0-100) | Done | Pending |
| P4-39 | Off-peak discount suggestions for owners | Done | Pending |

None of these use a trained AI model or an external AI service. Each is a fixed rule that reads booking, review and schedule data, so every result can be explained (`whyRecommended`, `whySuggested`, `riskFactors`, `reason`).

Updated 18 December 2026. Nothing here is committed yet.

## P4-36 · Barber and service recommendations (Milestone M6)

**Backend status:** done. **Frontend status:** pending (no screen calls these APIs yet).
**Method:** weighted scoring from ratings, review sentiment, popularity and the customer's own booking history. Weights are in `backend/config/recommendation.js` and sum to 1 per profile.

- **Cold start** (customer with no bookings): ranked by rating (55%), review sentiment (20%) and popularity (25%). `meta.strategy` is `COLD_START_TOP_RATED_AND_POPULAR`.
- **With history:** also uses how often the customer booked that barber, salon or category, their own ratings, and area. `meta.strategy` is `PERSONALIZED_BOOKING_HISTORY`.
- **Explanation:** every item has `whyRecommended` (up to 3 reasons) and `reasons[]`.
- Only `COMPLETED`, `CONFIRMED` and `IN_PROGRESS` bookings count as history.
- The sentiment part stays neutral until review sentiment is analysed.

### APIs (customer token, role `CUSTOMER`)

| Method | Path | Query (all optional) |
| --- | --- | --- |
| GET | `/api/customer/me/recommended-barbers` | `limit` (1-20, default 10), `branchId` |
| GET | `/api/customer/me/recommended-services` | `limit`, `branchId`, `categoryId` |
| GET | `/api/customer/me/recommended-salons` | `limit`, `area`, `city` |
| GET | `/api/customer/me/recommendations` | `limit`, `area`, `city` (salons, barbers and services together) |

Response `200` for `recommended-barbers` (shortened):

```json
{
  "success": true,
  "data": {
    "meta": { "isColdStart": true, "strategy": "COLD_START_TOP_RATED_AND_POPULAR", "basedOnBookings": 0 },
    "recommendations": [
      {
        "barberId": "<barberProfileId>",
        "bio": "...", "specialties": ["Fade"], "isAvailable": true,
        "salon": { "salonId": "<id>", "name": "Style Hub", "area": "Gulshan", "city": "Karachi" },
        "avgRating": 4.8, "ratingCount": 25, "completedBookings": 40, "yourBookings": 0,
        "matchScore": 78.5, "matchType": "TOP_RATED",
        "whyRecommended": "Recommended because it is rated 4.8/5 by 25 customers.",
        "reasons": ["it is rated 4.8/5 by 25 customers"]
      }
    ],
    "groups": { "available": [], "onBreak": [], "onLeave": [] }
  }
}
```

- Services items carry `serviceId`, `name`, `price`, `discountPercentage`, `finalPrice`, `durationMinutes`, `category`, `salon`.
- Salon items carry `salonId`, `name`, `address`, `area`, `city`, `location`, `avgRating`, `ratingCount`.
- Barbers are also split into `groups.available`, `groups.onBreak` and `groups.onLeave`.
- Errors: invalid query `400` `VALIDATION_ERROR`; missing or wrong token `401` or `403`.

### Frontend work

| Task | Detail |
| --- | --- |
| Service | Add `getRecommendedBarbers`, `getRecommendedServices`, `getRecommendedSalons` to `src/services/salonService.js` (axios `api.get`, send the token) |
| Screen | `ExploreScreen.js`: a "Recommended for you" row of barber cards and a row of service cards |
| Card | Name, rating, salon, `matchScore` and `whyRecommended` under the name |
| Tap | Open the barber or salon details screen with the returned IDs |
| Cold start | When `meta.isColdStart` is true, title the row "Top rated near you" |
| Barber groups | Show `groups.available` first; show on-break and on-leave barbers greyed out |
| States | Loading, empty list (hide the row), error with retry |

## P4-37 · Smart slot suggestions from booking density (Milestone M6)

**Backend status:** implemented and tested on 17 December 2026 (not yet committed).
**Frontend status:** pending.
**Method:** calculated from booking history with fixed rules. No AI model or external AI service is used.

### How it works

1. Free slots come from the same rules used for booking (working hours, breaks, leave, existing bookings).
2. The barber's `COMPLETED`, `CONFIRMED` and `IN_PROGRESS` bookings from the last 8 weeks are read.
3. For each free slot: in how many of the past same weekdays was the barber already booked at that time?
4. Least busy slots come first, then the closest to `preferredTime`, then the earliest.
5. With less than 4 weeks of history, density is not used and slots are ordered by `preferredTime`.

| Level | Share of past weeks booked |
| --- | --- |
| `LOW` | below 34% |
| `MEDIUM` | 34% to 66% |
| `HIGH` | 67% or more |

### API

`GET /api/customer/barbers/:barberId/suggested-slots`

`:barberId` is the **barber profile ID**. Header: `Authorization: Bearer <accessToken>`.

| Query | Rule |
| --- | --- |
| `date` | required, `YYYY-MM-DD` |
| `serviceId` or `serviceIds` | one is required; `serviceIds` is comma-separated |
| `preferredTime` | optional, `HH:mm` (was required before this change) |
| `limit` | optional, 1 to 20, default 5 |

Example: `?date=2026-12-24&serviceId=<serviceId>&preferredTime=22:00&limit=3`

Success `200` (from a test run with seeded data):

```json
{
  "success": true,
  "data": {
    "barberId": "<barberProfileId>",
    "serviceId": "<serviceId>",
    "date": "2026-12-24",
    "preferredTime": "22:00",
    "durationMinutes": 30,
    "strategy": "BOOKING_DENSITY",
    "history": { "weeksOfData": 6, "totalBookings": 196 },
    "totalSuggestedSlots": 3,
    "suggestedSlots": [
      {
        "startTime": "20:30",
        "endTime": "21:00",
        "differenceMinutes": 90,
        "density": { "busyWeeks": 0, "weeksChecked": 6, "share": 0, "level": "LOW" },
        "whySuggested": "Usually free: not booked at this time on the last 6 Thursdays."
      }
    ],
    "message": "Suggested slots fetched successfully"
  }
}
```

(The list is shortened to one item.)

- `strategy` is `BOOKING_DENSITY` or `NOT_ENOUGH_HISTORY`. In the second case `density` is `null`.
- `differenceMinutes` and `preferredTime` are `null` when no preferred time was sent.
- `serviceId` is `null` when `serviceIds` was used.
- No free slot: `200` with an empty `suggestedSlots` and the reason in `message`.

| Error | Response |
| --- | --- |
| Invalid query | `400` `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "..." } }` |
| Past date, unknown service, unknown barber | `400` or `404` `{ "success": false, "message": "..." }` |
| Missing or bad token | `401` `{ "success": false, "error": { "code": "...", "message": "..." } }` |

### Test data (at least 4 weeks)

Run from `backend/`, on a test database only:

```bash
node scripts/seedBookingDensity.js <barberProfileId>
node scripts/seedBookingDensity.js <barberProfileId> --clean
```

The first command adds 6 weeks of completed bookings; the second removes them. It needs seeded statuses,
a customer user and the barber's schedule. Seeded rows also appear in statistics, recommendations and
the customer's past bookings.

Pattern: the last 2 working hours are busy, the middle hour moderate, the first hour quiet.

### Frontend work for this ticket

| Task | Detail |
| --- | --- |
| Service call | Add `getSuggestedSlots(barberId, date, serviceIds, preferredTime, token)` to `src/services/bookingService.js`; send `serviceIds` comma-separated |
| Screen | On the date and time step (`BookingDetailsScreen.js`), add a "Quieter times" row above the slot list, after services, barber and date are chosen |
| Card | Show the time, a badge (`LOW` = Quiet, `MEDIUM` = Moderate, `HIGH` = Busy) and `whySuggested` |
| Selection | Tapping a suggestion selects that slot in the existing flow; booking is unchanged |
| No history | When `strategy` is `NOT_ENOUGH_HISTORY`, title the row "Suggested times" and hide the badge |
| States | Loading, empty (show `message`), error with retry; reload when barber, date or services change |

Frontend test: seed data, choose that barber and a future working day, confirm quiet times are listed first,
tap one and complete the booking; then repeat with a barber that has no history.


## P4-38 · No-show risk score, 0-100 (Milestone M6)

**Backend status:** implemented and tested on 18 December 2026. **Frontend status:** pending.
**Method:** heuristic score, documented below. Weights are in `backend/config/noShowRisk.js`.

An earlier version existed but reached 100 after a single bad booking, counted unfinished bookings and was not documented. It was reworked.

### Features and weights

The history is the customer's bookings of the last 12 months, over **all salons**.

| Feature | Meaning |
| --- | --- |
| `noShows` | bookings marked `NO_SHOW` |
| `lateCancels` | cancelled within 60 minutes of the start (cancel reason starts with `LATE_CANCEL`) |
| `completed` | bookings marked `COMPLETED` |
| `finished` | completed + noShows + lateCancels (pending and upcoming bookings are not counted) |
| `recentNoShows` | no-shows in the last 30 days |

```
score = 100 x noShows / (finished + 2)
      +  40 x lateCancels / (finished + 2)
      +   8  if recentNoShows > 0
      -   5  per 200 loyalty points (at most 15)
score is rounded and kept between 0 and 100
```

- The `+ 2` stops one bad booking from becoming 100.
- A customer with no finished booking gets **10** (`newCustomer: true`).

| Level | Score |
| --- | --- |
| `LOW` | below 20 |
| `MEDIUM` | 20 to 44 |
| `HIGH` | 45 or more |

Examples: 10 completed gives 0. 10 completed and 1 no-show a month ago gives 8. The same with the no-show last week gives 16. 3 completed, 1 late cancel, 4 no-shows (one recent) gives 52 (`HIGH`).

### Where it appears (barber token, role `BARBER`)

No new API: `riskScore`, `riskLevel` and `riskFactors` were added to bookings that already existed.

| Method | Path | Where the risk is |
| --- | --- | --- |
| GET | `/api/barber/appointments/today` | each item in `data.appointments[]` |
| GET | `/api/barber/bookings/upcoming?page=1&limit=10` | each item in `data.bookings[]` |
| GET | `/api/barber/dashboard/timeline?date=YYYY-MM-DD` | each booking row in `data.timeline[]` (`riskScore`, `riskLevel`) |

Booking item (shortened):

```json
{
  "_id": "<bookingId>",
  "startTime": "11:00",
  "customerId": { "_id": "<customerId>", "name": "Risky Raza" },
  "riskScore": 52,
  "riskLevel": "HIGH",
  "riskFactors": { "finishedBookings": 8, "noShows": 4, "lateCancels": 1, "recentNoShows": 1, "loyaltyDiscount": 0 }
}
```

The risk of all customers in a list is calculated with 3 database queries (it used to be 3 per customer). The number is advice for the barber only; nothing is blocked automatically. Customers never see it.

### Test data

From `backend/`, test database only:

```bash
node scripts/seedNoShowHistory.js <barberProfileId>
node scripts/seedNoShowHistory.js <barberProfileId> --clean
```

Creates four customers (emails `risk-seed-*@trimly.test`, no password): Reliable Rida (10 completed, score 0, `LOW`), Occasional Omar (7 completed, 2 no-shows, 26, `MEDIUM`), Risky Raza (52, `HIGH`), Brand New Bilal (no history, 10, `LOW`). They have past bookings only; to see a score on the dashboard, create an upcoming `CONFIRMED` booking for one of them with this barber. Automated test `noShowRisk.test.js` checks the ordering on this data.

### Frontend work

| Task | Detail |
| --- | --- |
| Screens | `BarberDashboardScreen.js` (today and timeline) and `BarberAppointmentsScreen.js` (upcoming) |
| Badge | On each booking card show a small badge from `riskLevel`: `LOW` green "Low risk", `MEDIUM` orange "Medium risk", `HIGH` red "High risk" |
| Number | Show `riskScore` as "Risk 52/100" |
| Details | Tapping the badge shows a short text built from `riskFactors`, for example "4 no-shows, 1 late cancel in the last 12 months" |
| New customer | Hide the badge when `riskFactors.finishedBookings` is 0; show "New customer" |
| Old data | If `riskLevel` is missing treat it as `LOW` |
| Store | `src/store/useBarberStore.js` already loads these three APIs; keep the new fields when mapping |

## P4-39 · Off-peak discount suggestions for owners (Milestone M6)

**Backend status:** implemented and tested on 18 December 2026. **Frontend status:** pending.
**Method:** fixed rule on booked time. Settings are in `backend/config/discountSuggestion.js`.

### How it works

1. For each of the next days (starting **tomorrow**; default 7, at most 14) the salon's **capacity** is the working time of all its available barbers (working hours minus the scheduled break; barbers marked unavailable that day are left out).
2. **Booked time** is the length of the salon's bookings with a blocking status (`CONFIRMED`, `IN_PROGRESS`, `COMPLETED`, `PENDING_CUSTOMER_RESCHEDULE`, `PENDING_BARBER_APPROVAL`).
3. `occupancyPercent = booked / capacity x 100`. Days with no capacity are skipped.
4. Below **35%** a suggestion is saved for that day. The emptier the day, the larger the discount:

| Occupancy | Suggested discount |
| --- | --- |
| below 15% | 20% |
| 15% to 24.9% | 15% |
| 25% to 34.9% | 10% |

5. The owner can **accept** or **ignore** each suggestion. A decision is kept: asking again returns the same suggestion with its status. A pending suggestion whose day later reaches 35% becomes `EXPIRED` and disappears from the list.
6. **Accept** sets `discountPercentage` on the salon's services (all active services, or the chosen ones). The previous values are saved in `appliedServices[].previousDiscountPercent`.

Status values: `PENDING`, `ACCEPTED`, `IGNORED`, `EXPIRED`.

**Known limits:**
- A discount is permanent until the owner changes it. It is shown in recommendations, but the booking price calculation does not apply `discountPercentage` yet. The existing owner "Update service" API can remove it.
- A suggestion applies to the whole salon, not to single hours.

### APIs (owner token, role `SALON_OWNER`, approved salon)

`branchId` comes from the query (GET) or the body (PATCH), as for the other owner APIs.

**1. List suggestions**

`GET /api/owner/discount-suggestions?branchId=<branchId>&days=7`

```json
{
  "success": true,
  "message": "Discount suggestions fetched successfully",
  "data": {
    "branchId": "<branchId>",
    "thresholdPercent": 35,
    "daysChecked": 7,
    "totalSuggestions": 1,
    "suggestions": [
      {
        "suggestionId": "<suggestionId>",
        "date": "2026-12-19",
        "occupancyPercent": 20.8,
        "bookedMinutes": 100,
        "capacityMinutes": 480,
        "suggestedDiscountPercent": 15,
        "status": "PENDING",
        "reason": "Only 20.8% of the barbers' time is booked on 2026-12-19. A 15% discount can fill the empty slots."
      }
    ]
  }
}
```

**2. Accept**

`PATCH /api/owner/discount-suggestions/:suggestionId/accept`

Body (`serviceIds` and `discountPercentage` are optional; percentage 1 to 70, default is the suggested one):

```json
{ "branchId": "<branchId>", "serviceIds": ["<serviceId>"], "discountPercentage": 12 }
```

Response `200`: `message` "Discount applied to the services", `data` is the suggestion with `status: "ACCEPTED"` and

```json
"appliedServices": [{ "serviceId": "<serviceId>", "previousDiscountPercent": 5, "discountPercent": 12 }]
```

**3. Ignore**

`PATCH /api/owner/discount-suggestions/:suggestionId/ignore`

Body: `{ "branchId": "<branchId>" }`. Response `200`: `message` "Discount suggestion ignored", `data` with `status: "IGNORED"`. No service is changed.

**Errors** (`{ "success": false, "error": { "code": "...", "message": "..." } }`)

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | missing or bad `branchId`, `days` over 14, percentage over 70 |
| 400 | `INVALID_SERVICE` | a service is not an active service of this salon |
| 403 | `UNAUTHORIZED` | the salon belongs to another owner |
| 404 | `BRANCH_NOT_FOUND` / `SUGGESTION_NOT_FOUND` | unknown ID |
| 409 | `SUGGESTION_ALREADY_DECIDED` | already accepted, ignored or expired |
| 409 | `SUGGESTION_EXPIRED` | the day has already started |

### Frontend work

| Task | Detail |
| --- | --- |
| Service | Add `getDiscountSuggestions(branchId, days)`, `acceptDiscountSuggestion(id, body)`, `ignoreDiscountSuggestion(id, branchId)` to `src/services/ownerService.js` |
| Screen | A card "Quiet days ahead" on `OwnerHubScreen.js` (count of `PENDING` suggestions) opening a new `OwnerDiscountSuggestionsScreen` in `screens/Owner/Hub/` |
| Item | Date, an occupancy bar (`occupancyPercent` of 100, with a mark at 35%), "Suggested discount 15%" and `reason` |
| Actions | "Apply" (calls accept, can open a small sheet to pick services and a percentage 1-70) and "Ignore" |
| After action | Replace the item with the returned one and show its status; show a toast with "Discount applied to N services" |
| Status | Show `ACCEPTED` and `IGNORED` items greyed out with their status; hide `EXPIRED` (not returned) |
| Salon | Use the owner's selected `branchId`; refetch when it changes |
| Errors | `409` (already decided): refetch the list; `403`: show "You do not own this salon" |
| Note | Tell the owner the discount stays until they change it in Services |


## How to test P4-36 to P4-39

Use a **test database** (the seed scripts write to the database in `MONGO_URI`). Run commands from `backend/`.

### A. Automated tests

```bash
npm test
```

The new files are `slotSuggestions.test.js` (P4-37), `noShowRisk.test.js` (P4-38) and `discountSuggestions.test.js` (P4-39). They use an in-memory database.

### B. Setup for Postman

1. `npm run dev` (server on port 5000).
2. `node scripts/seedStatuses.js`, then `node scripts/seedTestData.js`. It creates `testcustomer@trimly.com`, `testbarber@trimly.com` and `testowner@trimly.com`, all with the password printed by the seed script (`Test@123`).
3. In Postman call `POST /auth/login` with `{ "email": "...", "password": "..." }` once per role and keep the three `accessToken` values. Send each as `Authorization: Bearer <token>`.
4. Find the IDs: `GET /api/owner/salons` can fail (known bug), so read `_id` values from MongoDB for the test salon (`branches`), the barber profile (`barberprofiles`) and a service (`services`).

### C. P4-36 recommendations (customer token)

1. `GET /api/customer/me/recommended-barbers`. A customer with no bookings gets `meta.isColdStart: true`. Each item has `whyRecommended`.
2. Repeat for `recommended-services`, `recommended-salons` and `me/recommendations`.
3. Add `?limit=2` and check only 2 items return; `?limit=50` returns `400`.
4. Book and complete a service with one barber, then call again: `meta.strategy` becomes `PERSONALIZED_BOOKING_HISTORY` and that barber ranks higher.

### D. P4-37 smart slot suggestions (customer token)

1. `node scripts/seedBookingDensity.js <barberProfileId>` (adds 6 weeks of history).
2. `GET /api/customer/barbers/<barberProfileId>/suggested-slots?date=<a future working day>&serviceId=<serviceId>&preferredTime=22:00&limit=5`.
3. Expect `strategy: "BOOKING_DENSITY"`, slots with `density.level` `LOW` first, and `whySuggested` such as "Usually free: ...".
4. Without `date` or service: `400 VALIDATION_ERROR`. For a barber with no history: `strategy: "NOT_ENOUGH_HISTORY"` and slots close to `preferredTime`.
5. Clean up: `node scripts/seedBookingDensity.js <barberProfileId> --clean`.

### E. P4-38 no-show risk (barber token)

1. `node scripts/seedNoShowHistory.js <barberProfileId>`.
2. In MongoDB create (or in the app book) a `CONFIRMED` booking for today or a later date with this barber for "Risky Raza", and one for "Reliable Rida" (customers with email `risk-seed-risky@trimly.test` and `risk-seed-reliable@trimly.test`).
3. With the barber token call `GET /api/barber/appointments/today`, `GET /api/barber/bookings/upcoming` and `GET /api/barber/dashboard/timeline?date=<date>`.
4. Expect Raza `riskScore` 52 and `riskLevel` `HIGH`, Rida `0` and `LOW`, and `riskFactors` filled.
5. Mark a booking no-show with `PATCH /api/bookings/<bookingId>/no-show` (barber token, booking must be `CONFIRMED`); the customer's score rises on the next call.
6. Clean up: `node scripts/seedNoShowHistory.js <barberProfileId> --clean`.

### F. P4-39 discount suggestions (owner token)

1. `GET /api/owner/discount-suggestions?branchId=<branchId>&days=7`. With no bookings every working day is 0% and gets a `20%` suggestion. Copy a `suggestionId`.
2. Create a `CONFIRMED` booking for tomorrow covering more than 35% of the barber's working time and call again: tomorrow is no longer listed.
3. `PATCH /api/owner/discount-suggestions/<suggestionId>/accept` with `{ "branchId": "<branchId>" }`. Check `status: "ACCEPTED"`, `appliedServices`, and in `GET /api/owner/services?branchId=...` the services now have the discount.
4. Call accept again: `409 SUGGESTION_ALREADY_DECIDED`. Call the list again: the item keeps `ACCEPTED`.
5. Take another `suggestionId` and call `.../ignore` with `{ "branchId": "<branchId>" }`: `status: "IGNORED"`, services unchanged.
6. Checks: owner token of another salon gives `403 UNAUTHORIZED`; `days=30` gives `400`; `discountPercentage: 80` gives `400`.
7. To undo an accepted discount, set the services' `discountPercentage` back with `PUT /api/owner/services/<serviceId>`.

------------------------------------------------------------------------

*Document status: Working progress report --- pending alignment with the
original four milestones.*
