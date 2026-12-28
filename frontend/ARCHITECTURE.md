# Trimly frontend architecture

Use the existing React Native, React Navigation and Zustand setup. Keep each change small enough to verify with the current Node tests. Keep the current screens and API contracts working while extracting logic.

## Where code belongs

| Directory under src | Responsibility | Example |
| --- | --- | --- |
| navigation | Register screens, wire role gates and own route history | BarberTabNavigator supplies NoSalonScreen to the gate |
| screens | Compose controls, pass inputs and callbacks, handle navigation and screen-specific presentation | ExploreScreen connects map, results and preview |
| components/ui | Reusable controls and surfaces driven by props and the theme | SearchField, ActionButton, Card, TabIcon |
| components/shared or a role folder | UI specific to a workflow or role | PinPickerModal, SalonPreview |
| hooks | Coordinate state, requests, cancellation, focus and native events | useMapStyle, useExploreLayout |
| store | Share session or domain state across screens | useOwnerSalonStore, useChatStore |
| services | Own endpoint paths, transport, response validation and domain operations | bookingReads, breakPolicyService, mapStyleService |
| utils | Standalone calculations, formatters and validation | salonMap, requestId |
| theme | Semantic colors, typography, spacing, motion and session theme selection | useTheme, useThemedStyles |

## Decisions for new work

- Start with local state for one component. Extract a hook when a screen coordinates several effects or a flow is shared. Use a store only if multiple screens need the same live state. Keep one owner for each value.
- Compose routes in navigation. Pass callbacks into reusable UI. A component must not import a screen.
- Use a domain service for network operations. Reuse the existing authenticated API client for Trimly. Keep external map requests separate so they never receive customer credentials. Preserve each endpoint's existing response shape, error handling and retry rules.
- Keep account, role and salon checks around asynchronous work. Ignore late responses after a scope change. Avoid retrying uncertain writes. Use existing helpers for pricing, permissions, status and dates.
- Prefer components/ui for new controls. Check components/core, components/layout and components/shared before adding a duplicate. Migrate an older consumer only after checking its props, loading, error, disabled, accessibility and keyboard behavior.
- Use semantic theme pairs such as card and onCard. Declare style factories outside the component and call useThemedStyles inside it. Keep legacy Colors imports in untouched screens. Changing the session theme updates migrated components only.
- For a new component, test the public behavior with tests/support/ui.cjs. Cover the relevant loading, empty, failed, retry, success and account-switch cases. Keep fixtures out of app code.

## Example flow

Explore and the owner pin picker call useMapStyle. The hook owns the request lifetime and retry counter. mapStyleService reads the public style. exploreMapStyle transforms layers for the caller's palette. Explore also calls useExploreLayout for map padding and sheet dimensions. Both maps keep their own selection state.

## Verification

Run from frontend.

```powershell
node --test tests/architecture.test.cjs
node --test tests/*.test.cjs
git diff --check
```

The architecture test checks direct imports and fetch calls, relative path casing, circular dependencies and literal hex or RGB colors in components/ui. It follows static imports and literal require paths. It cannot prove runtime behavior. On Android check opening and retrying the map, keeping the selected pin, navigating between roles, and handling real device insets.

## Loading and recovery

Use `readState` and `Feedback` from `components/ui/Feedback` for ordinary reads. Get the default styles with `useThemedStyles(feedbackStyles)` on the page background. Existing screens may pass their own styles. Keep translations, actions and authorization with the caller.

- Show loading while waiting for the initial response. Only show empty results after a successful read.
- Pass `keepData` only for reusable data belonging to the same account, role, salon and filters. A failed refresh can then show a stale warning alongside those rows. Clear prior data on a scope change.
- Pass a zero-argument retry callback for a failed read. Keep payment, cancellation, submission and other write recovery in their dedicated workflows.

## Screen migration

Migrate one screen at a time. Use the theme for styles, retain translated text, and check both palettes, large fonts and reduced motion. Explore uses the same motion preference for camera moves and settling the sheet. Dragging must still work when animation is disabled. Test short screens where two stops can have the same visible height.

Before redesigning another screen, extract its workflow separately from visual changes. Booking selection, booking review and My Bookings now use `useBookingSelection`, `useBookingReview` and `useMyBookings`. Keep booking card action rules in `utils/bookingCard.js` and submission recovery in `services/bookingRecovery.js`. Owner service editing uses `useOwnerServices` and the validation rules in `utils/ownerServiceForm.js`. Salon onboarding uses `useSalonApplications` for the list, `useSalonApplicationForm` for draft updates and submission, and `useStorefrontPreview` for private photos.

The barber dashboard and appointment list use `useBarberDashboard` and `useBarberAppointments` for reads, refreshes and navigation. Keep tab filters, time comparisons and service display rules in `utils/barberSchedule.js`. Keep existing tests and public exports working. Legacy navigation helpers and older UI components remain in place until their callers are migrated.
