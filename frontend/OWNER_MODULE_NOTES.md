# Trimly Owner Module — Development & Verification Notes

> **Purpose:** Keep the Owner module's decisions, implementation progress, API requirements, and verification checklist in one place. Update this file as development progresses.

## 1. Project Context

- Project: Trimly
- Repository: `MxAli-56/Trimly`
- Current branch: `main`
- Frontend: React Native + Expo
- Owner role: `SALON_OWNER`
- Owner module location: `frontend/src/screens/Owner/`

## 2. Owner Navigation

The Owner module must have exactly **three bottom tabs**:

1. **Hub** — Dashboard and daily operations.
2. **Profile** — Salon information, services, gallery, and owner settings.
3. **Staff** — Barber management and staff operations.

All other screens, modals, and actions must open from these three tabs.

Do not create additional bottom tabs.

Keep the existing `screens/Owner/` folder structure. Do not create unnecessary folders or split files without a good reason.

## 3. Design Direction

- Premium salon and grooming experience.
- Warm cream/off-white backgrounds.
- Dark brown/black headers and surfaces.
- Restrained gold accents.
- White cards with clean spacing and rounded corners.
- Professional, compact, readable layouts.
- Avoid generic AI-style dashboards and excessive decoration.

Use the existing theme constants:

`frontend/src/constants/Colors.js`

Reuse existing core components where appropriate:
- `Button.js`
- `Input.js`
- `Card.js`
- `ScreenContainer.js`

## 4. Development Rules

- Build API-ready screens, not static demo screens.
- Do not invent backend endpoints, request methods, or payload structures.
- Do not use fake revenue, bookings, reviews, barbers, or other sample data.
- Do not use placeholder arrays to make screens look populated.
- Implement proper loading, empty, error, retry, and refresh states.
- Keep API calls inside service files, not directly inside screen components.
- Keep screen state and API logic organized in hooks where appropriate.
- When backend contracts arrive, update the service layer and response mapping.
- Provide complete, copy-paste-ready files when changing code.
- Avoid unnecessary files, folders, components, and refactoring.

## 5. Owner Module Information Architecture

### Tab 1 — Hub

**Main screen**
- Today's Schedule
- Today's Overview (only when supported by confirmed M5 requirements and APIs)
- Quick Actions (only when supported by confirmed M5 requirements and APIs)
- Relevant daily operational information

**Planned related screens/actions**
- All Appointments / master calendar
- Appointment Details
  - Reschedule
  - Cancel
- Analytics
  - Revenue trends
  - Peak hours
  - Top-performing barbers
- Reviews
  - Customer ratings
  - Owner reply

### Tab 2 — Staff

**Main screen**
- Pending Barber Applications
- Active Barbers
- Staff overview
- Shift information and controls, when supported by backend APIs

**Planned related screens/actions**
- Approve or decline applications
- Barber details
- Chair assignment
- Morning/evening shift controls
- Store-hours overrides, if included in the confirmed milestone scope

### Tab 3 — Profile

**Main screen**
- Store Information
- Salon Address
- Operating Hours
- Salon Gallery
- Assigned Barbers
- Services & Pricing

**Planned related screens/actions**
- Manage Services
- Active/inactive service controls
- Add/Edit Service
  - Title
  - Price
  - Duration
  - Category
- Owner Settings
- Account Security
- Logout

**Important:** The existing Profile screen should remain the place where the owner can edit salon details directly. Do not redesign it into a generic navigation dashboard.

## 6. Current Implementation — Verify Before Continuing

The following files have been provided as proposed implementations. Their presence and correctness in the local project still need to be checked.

### Hub

- [ ] `frontend/src/services/ownerService.js`
- [ ] `frontend/src/screens/Owner/useOwnerHub.js`
- [ ] `frontend/src/screens/Owner/OwnerHubScreen.js`

Expected current scope:
- Today's Schedule
- Recent Reviews
- Loading, empty, error, retry, and pull-to-refresh states

### Staff

- [ ] `frontend/src/screens/Owner/Staff/useOwnerStaff.js`
- [ ] `frontend/src/screens/Owner/Staff/OwnerStaffScreen.js`

Expected current scope:
- Pending applications
- Active barbers
- Add Barber action
- Approve/decline actions
- Loading, empty, error, retry, and pull-to-refresh states

### Profile

- [ ] `frontend/src/screens/Owner/Profile/OwnerServicesScreen.js`
- [ ] `frontend/src/services/ownerService.js`

Expected Services & Pricing scope:
- Load services from the backend.
- Display actual service names, categories, prices, durations, and statuses.
- Add a service through the backend.
- Validate service name, price, duration, and category.
- Handle loading, empty, error, retry, and refresh states.
- Price editing to be implemented after its API contract is confirmed.

### Existing files to inspect

- [ ] `frontend/src/screens/Owner/OwnerProfileScreen.js`
- [ ] `frontend/src/navigation/OwnerTabNavigator.js`
- [ ] `frontend/src/navigation/RootNavigator.js`
- [ ] `frontend/src/store/useAuthStore.js`
- [ ] `frontend/src/services/api.js`

## 7. Important Technical Checks

Before connecting or continuing the screens, verify:

### Authentication
- [ ] Confirm the actual token property in `useAuthStore`.
- [ ] Confirm how the current user and salon information are stored.
- [ ] Confirm the correct Authorization header format.
- [ ] Confirm the API client configuration and base URL.
- [ ] Ensure screens handle missing/expired authentication properly.

### Owner Service
- [ ] Confirm the API import path is correct.
- [ ] Ensure authenticated requests receive the token.
- [ ] Check that GET requests pass authentication correctly.
- [ ] Check that POST/PATCH requests use the actual backend payloads.
- [ ] Confirm response extraction against real API responses.
- [ ] Do not leave guessed routes or payloads connected.

### Navigation
- [ ] Confirm `OwnerTabNavigator` uses React Navigation, not HTML elements.
- [ ] Add exactly three tabs: Hub, Profile, Staff.
- [ ] Connect the existing Profile screen.
- [ ] Connect Hub and Staff screens.
- [ ] Update `RootNavigator` so `SALON_OWNER` opens the Owner tab navigator.
- [ ] Verify tab switching and nested navigation.
- [ ] Verify logout and account switching.

### UI and Functionality
- [ ] Check loading states.
- [ ] Check empty states.
- [ ] Check error messages and retry actions.
- [ ] Check pull-to-refresh.
- [ ] Check modal opening and closing.
- [ ] Check buttons with unavailable APIs do not report false success.
- [ ] Check smaller screens and scrolling.
- [ ] Check safe areas and keyboard behavior.

## 8. Backend API Integration

**Rule:** Endpoint paths, HTTP methods, request bodies, and response structures must come from the backend team's actual API documentation or confirmed implementation.

Currently, the proposed Owner service uses unconfigured endpoint constants. Do not treat these as working API integrations.

When backend APIs are provided:

- [ ] Record the endpoint and HTTP method.
- [ ] Record required headers.
- [ ] Record request parameters/body.
- [ ] Record an actual example response.
- [ ] Update the service adapter.
- [ ] Update response mapping if necessary.
- [ ] Test success and failure cases.
- [ ] Verify the UI updates using real backend data.

## 9. Milestone Scope

Only implement functionality that belongs to the confirmed M5 requirements.

Do not automatically implement every item in the broader Owner information architecture.

Before starting a feature:
- [ ] Confirm its milestone/ticket.
- [ ] Confirm what the ticket requires.
- [ ] Identify which screen owns the feature.
- [ ] Check whether its backend API exists.
- [ ] Keep unsupported functionality out of the implementation.

## 10. Git and Repository Safety

Last known repository state:
- Branch: `main`
- Last confirmed synced commit: `2459c2b`
- Working tree was clean at that point.
- A local stash exists:

`stash@{0}: On main: Local backend db config`

**Do not pop or drop this stash without checking with the user.**

Before pulling, merging, or committing:
- [ ] Check `git status`.
- [ ] Check the current branch.
- [ ] Preserve unrelated local changes.
- [ ] Never commit `.env`, Firebase service keys, `google-services.json`, keystores, passwords, or build artifacts.

## 11. Working Checklist

### Hub
- [ ] Verify files exist and imports work.
- [ ] Verify authentication and service calls.
- [ ] Verify schedule states.
- [ ] Verify review states.
- [ ] Confirm actual M5 scope.
- [ ] Connect confirmed APIs.
- [ ] Test on device.

### Staff
- [ ] Verify files exist and imports work.
- [ ] Verify authentication and service calls.
- [ ] Verify pending application states.
- [ ] Verify active barber states.
- [ ] Verify Add Barber flow against the actual API.
- [ ] Verify approve/decline flows against the actual API.
- [ ] Confirm actual M5 scope.
- [ ] Test on device.

### Profile
- [ ] Preserve the existing owner-editable profile experience.
- [ ] Verify salon information.
- [ ] Verify operating hours.
- [ ] Verify services and pricing.
- [ ] Verify gallery.
- [ ] Confirm actual M5 scope before adding functionality.

### Navigation and Final Testing
- [ ] Exactly three tabs.
- [ ] Owner role opens the correct navigator.
- [ ] All screens are reachable.
- [ ] No broken imports or navigation actions.
- [ ] No fake data.
- [ ] No false success messages.
- [ ] No runtime errors.
- [ ] Test on a physical device.

## 12. P4-29 — Owner Price Updates / Services & Pricing

**Status:** Frontend implementation in progress. Backend contracts and integration testing pending.

### Screen and service files

- [ ] `frontend/src/screens/Owner/Profile/OwnerServicesScreen.js`
- [ ] `frontend/src/services/ownerService.js`

### API contracts

The backend teammate shared this endpoint:

**Create Service**
```http
POST /api/owner/services
Authorization: Bearer <OWNER_TOKEN>
```

The exact request body and response structure have not yet been confirmed.

The following payload is currently assumed by the frontend and must be verified with the backend team:

```json
{
  "name": "Classic Haircut",
  "category": "Hair",
  "price": 800,
  "duration": 30
}
```

The following GET endpoint is also a proposed contract, not yet confirmed by the backend team:

**Get Services**
```http
GET /api/owner/services?page=1&limit=100
Authorization: Bearer <OWNER_TOKEN>
```

### Proposed price-update API

The following route is a proposal and must not be treated as a confirmed backend endpoint:

```http
PATCH /api/owner/services/:serviceId/price
Authorization: Bearer <OWNER_TOKEN>
```

Expected purpose:
- Update the price of an existing service.
- Persist the new price.
- Return the updated service or a success response.

Exact request body and response must be obtained from the backend team.

### Frontend implementation checklist

- [ ] Remove static sample service data.
- [ ] Load services through the service layer.
- [ ] Display actual backend service information.
- [ ] Add service through `ownerService.createService`.
- [ ] Add authenticated GET service method to `ownerService.js`.
- [ ] Confirm correct Zustand auth-store import and token property.
- [ ] Confirm the `Colors` import path from the Profile folder.
- [ ] Validate service name is not empty.
- [ ] Validate service name length.
- [ ] Validate price is a positive whole number.
- [ ] Validate duration is a positive whole number.
- [ ] Validate category.
- [ ] Prevent duplicate submissions while a request is in progress.
- [ ] Show backend errors to the owner.
- [ ] Refresh the service list after successful creation.
- [ ] Remove local-only active/inactive toggling until a real backend endpoint is available.
- [ ] Do not display fake services when the backend returns an empty list.

### Backend contract verification checklist

- [ ] Confirm GET `/api/owner/services` exists.
- [ ] Confirm GET query parameters and pagination behavior.
- [ ] Obtain an actual GET response example.
- [ ] Confirm POST `/api/owner/services` request body fields.
- [ ] Confirm whether the backend expects `duration`, `durationMinutes`, or another field.
- [ ] Confirm category values accepted by the backend.
- [ ] Obtain an actual POST success response.
- [ ] Confirm duplicate service behavior.
- [ ] Confirm validation and error response formats.
- [ ] Confirm whether the backend returns the created service directly or inside a `data` object.
- [ ] Confirm price-update endpoint and HTTP method.
- [ ] Confirm price-update request body and response.
- [ ] Confirm whether price history is required for P4-29.

### Final integration and device testing

- [ ] Test loading services with a valid owner token.
- [ ] Test behavior with a missing or expired token.
- [ ] Test an empty service list.
- [ ] Test successful service creation.
- [ ] Test invalid or empty service name.
- [ ] Test invalid price values.
- [ ] Test invalid duration values.
- [ ] Test invalid category.
- [ ] Test backend validation errors.
- [ ] Verify the created service appears in the list.
- [ ] Verify service data remains after leaving and reopening the screen.
- [ ] Test pull-to-refresh.
- [ ] Test loading and error states.
- [ ] Test modal open, close, cancel, and keyboard behavior.
- [ ] Test price editing once the backend endpoint is confirmed.
- [ ] Verify updated prices persist after reopening the screen.
- [ ] Test the complete flow on a physical device.

**Important:** P4-29 must not be marked complete until the actual backend contracts have been confirmed and the complete service creation and price-update flows have been tested.

## 13. Development Progress Log

Update this section after each completed task.

| Date | Task | Status | Notes |
|---|---|---|---|
| | Owner Hub | Pending verification | |
| | Owner Staff | Pending verification | |
| | Owner Navigation | Pending | |
| | Owner Profile | Existing screen; verify later | |
| 2026-12-05 | P4-29 Services & Pricing frontend | In progress | API-driven screen and validation prepared; GET contract and POST body still need backend confirmation. Price-update API pending confirmation. |
| | Backend integration | Pending API contracts | |

---

**Golden rule:** Verify before assuming. Use real backend contracts, preserve the agreed three-tab structure, and never add fake data just to fill a screen.