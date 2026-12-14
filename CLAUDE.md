# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository layout

Monorepo with two independent packages (no root `package.json`):

- `backend/` — Node.js + Express 5 + Mongoose API (ES modules, `"type": "module"`). This is where most work happens.
- `frontend/` — React Native / Expo app (Zustand, React Navigation, axios, socket.io-client, Firebase phone auth, MapLibre). Source in `frontend/src/` (screens, navigation, store, services, hooks, components). Has no scripts defined in `package.json`.
- `admin-web/` (React admin panel) is mentioned in the README but does not exist yet.

Design docs worth reading before touching related areas: `Trimly.md` (business rules + schema blueprint), `TRIMLY_PROGRESS_REPORT.md`, `backend/AUTHENTICATION_DOCUMENTATION.md`, `frontend/OWNER_MODULE_NOTES.md` (Owner screens/API requirements), `backend/documentation/`.

## Backend commands

Run all from `backend/`:

```bash
npm install
npm run dev            # nodemon app.js
npm start              # node app.js
npm test               # jest (ESM: node --experimental-vm-modules)
npx jest tests/unit/cancellationReschedule.test.js           # single test file
npm run test:watch
npm run test:coverage
node scripts/seedTestData.js     # test users for every role (also seedAllData.js, seedStatuses.js, branchSeeder.js)
```

- **Always run from `backend/`**: `config/env.js` loads `dotenv` from `../.env` (the repo-root `.env`, not `backend/.env`), relative to the cwd.
- Tests use `mongodb-memory-server` (`tests/setup.js` connects before all, wipes every collection after each test) — no external DB needed. Only test files matching `**/tests/**/*.test.js` run.
- Health check: `GET /api/v1/health`. Default port 5000.
- No linter is configured.

## Backend architecture

Layered monolith: **route → (middleware) → controller → service → repository → model**.

- `app.js` mounts routers, then `connectDB()` → `initializeSocket(httpServer)` (Socket.IO, `config/socket.js`, used for chat/real-time) → `startInAppNotificationJob()` (node-cron, every minute, calls `processDueNotifications`). The server is an `http.Server`, not `app.listen`.
- Mount points: `/auth`, `/api/customer`, `/api/bookings`, `/api/barber`, `/api/owner`, `/api/reviews`, `/api/chat`, `/api/notifications`, `/api/whatsapp` (test), `/api/webhooks/whatsapp`. The WhatsApp webhook is mounted **before** `express.json()` deliberately (needs raw body) — keep that ordering.
- `services/` is organised by domain subfolder (`auth/`, `barber/`, `booking/`, `chat/`, `customer/`, `owner/`, `notification/`, …); `validation/` (Joi) mirrors the same domains. Routes wire `validateBody/validateParams/validateQuery` (`middleware/validateBody.js`) with a Joi schema.
- Some files live in a slightly unexpected folder (e.g. `repository/bookingDetailsService.js`); check with grep rather than assuming by name.
- Naming convention: `xxxModel.js`, `xxxRepository.js`, `xxxService.js`, `xxxController.js`, `xxxRoute.js`.

### Auth & RBAC

- JWT access token (stateless, `middleware/Auth.js` → `req.user = {id, email, roles}`) + stateful refresh tokens (`authTokenModel`, revocation). Phone OTP via Firebase.
- Roles in `config/role.js`: `CUSTOMER`, `BARBER`, `SALON_OWNER`, `ADMIN`. Route guard order is `authenticate` then `requiredRoles(...ROLES.X)` (`middleware/Access.js` re-reads the user from DB and rejects soft-deleted users, so role checks are DB-authoritative, not token-authoritative).
- `middleware/requireSalon.js` (`requireSalonAssociation`) gates barber routes on `BarberProfile.currentBranchId`.
- Owners can own **multiple salons (branches)**; owner endpoints are scoped to salons the authenticated user owns (recent work: `GET /api/owner/salons`).

### Conventions

- Response envelope — success: `{ success: true, message, data }`; error: `{ success: false, error: { code: "UPPER_SNAKE", message } }`. Match this in new controllers/middleware.
- Booking domain (see `Trimly.md` for full rules): 30% deposit, 2-min barber-accept hold then 3-min payment hold, off-peak next-day flow with refund records on rejection, end time = start + sum of service durations. Booking statuses come from a `statusModel` dictionary seeded by `scripts/seedStatuses.js`/`statusSeeder.js` — seed it before booking flows work on a fresh DB.
- Notifications: in-app (cron job above), Expo push (`expo-server-sdk`), and WhatsApp reminders (`jobs/whatsappReminderJob.js`).
- Git workflow (from `ParallelGithubWork.md`): branch off an up-to-date `main` (e.g. `p4-23-slot`), PR with `Closes #N`, reviewer approves, merge on GitHub, then pull `main` locally and delete the branch.


## Architectural Rules (STRICT)

### 1. Layered Monolith Rules
- **NEVER** import Mongoose models directly inside `services/` or `controllers/`. 
  - Models should only be imported in `repository/`.
  - Services must import `repository/` functions.
- **ALWAYS** use the `Repository Pattern`. If a query doesn't exist in the repository, create a new function there first.
- **NEVER** put business logic inside controllers. Controllers only handle `req`/`res` and call services.

### 2. Multi-Salon Ownership (CRITICAL)
- Owners can have multiple salons (Branches).
- **ALWAYS** use the `verifyBranchOwnership(ownerId, branchId)` helper in owner services.
- **NEVER** use `findBranchByOwnerId` (deprecated).
- Every owner controller must extract `branchId` from `req.query` (for GET/DELETE) or `req.body` (for POST/PUT/PATCH).

### 3. Error Handling
- **NEVER** throw generic errors in services. Use specific error codes:
  - `BRANCH_NOT_FOUND`
  - `UNAUTHORIZED`
  - `BARBER_NOT_FOUND`
  - `INVALID_SERVICE`
  - `SERVICE_EXISTS`
- Controllers must map these error codes to specific HTTP statuses (e.g., `BRANCH_NOT_FOUND` → 404, `UNAUTHORIZED` → 403).

### 4. Validations
- **ALWAYS** use Joi schemas in `validation/` folder.
- Apply middleware via `validateBody`, `validateParams`, or `validateQuery` in routes.

### 5. Responses
- **ALWAYS** follow this format:
  - Success: `{ success: true, message: "...", data: {...} }`
  - Error: `{ success: false, error: { code: "ERROR_CODE", message: "..." } }`