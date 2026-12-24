# Trimly Web Super Admin – Frontend + Backend Context

Is file mein super admin web app (`admin-web/`) aur uske backend ka poora context hai.

---

## 1. Ye kya hai

Super Admin salon owners ki **salon applications** review karta hai. Har salon (Branch) apni alag application hai:

`DRAFT → PENDING → APPROVED / REJECTED`

- **Approve** → salon customers ko dikhta hai aur booking le sakta hai.
- **Reject** (reason ke saath) → owner wahi application theek karke dobara submit karta hai.
- Admin apni hi (khud ke owner wali) salon approve nahi kar sakta.

---

## 2. Repo mein jagah

| Cheez | Path |
|---|---|
| Admin frontend | `admin-web/` |
| Admin backend routes | `backend/route/adminRoute.js` |
| Application repository | `backend/repository/salonApplicationRepository.js` |
| Admin login script | `backend/scripts/createSuperAdmin.js` (`npm run create-admin`) |
| Purani salons ko theek karne wali script | `backend/scripts/reconcileSalonApproval.js` |
| QA test data script | `backend/scripts/seedSalonApplications.js` |
| Backend guide (owner + admin API) | `backend/documentation/SALON_REGISTRATION_BACKEND_GUIDE.md` |

---

## 3. Frontend (`admin-web/`)

**Stack:** React 19, Vite 7, Tailwind CSS v4, react-router-dom 7, axios, lucide-react.

**Theme (Trimly mobile app jaisa):** ink `#171513`, gold `#C18D4E`, cream background `#F5F2ED`, sand border `#DED5CA`. Tokens `src/index.css` ke `@theme` mein hain (`ink-*`, `gold-*`, `cream`, `sand`, `brand-success/error/warning/info`).

### Chalane ka tareeqa
```bash
cd admin-web
npm install
npm run dev        # http://localhost:5173
npm run build      # production build
```
- Backend default `http://localhost:5000`. Alag ho to `.env` mein `VITE_BACKEND_URL` (dev proxy) ya `VITE_API_BASE_URL` (direct) set karein.
- Dev proxy `vite.config.js` mein `/api` **aur** `/auth` dono backend ko bhejta hai (`/auth` token refresh ke liye). Production mein bhi dono raaste backend tak jane chahiye.

### Screens / routes (`src/App.jsx`)
| Route | Page | Kaam |
|---|---|---|
| `/login` | `LoginPage` | Admin login |
| `/dashboard` | `DashboardPage` | Greeting, waiting-review alert (24 ghante se purani ho to laal), 4 stat cards, status donut, "Waiting longest", "Recent activity" |
| `/salon-applications` | `SalonApplicationsPage` | Tabs Pending/Approved/Rejected/All with counts, search (salon, area, owner, phone, CNIC), pagination, mobile cards |
| `/salon-applications/:id` | `SalonApplicationDetailsPage` | Private storefront photo, public photos, salon details, map pin, opening hours, owner (poora CNIC, OTP verified), review history, Approve/Reject |
| `/salon-requests/*` | redirect | Purane links `/salon-applications` par jate hain |

### Zaroori files
- `src/api/axiosClient.js` – bearer token lagata hai; 401 par refresh token se **chupke se naya token** leta hai (ek hi refresh sab requests share karti hain), request dobara bhejta hai; refresh fail ho to session khatam.
- `src/utils/session.js` – tokens `sessionStorage` mein.
- `src/context/AuthContext.jsx`, `ToastContext.jsx`, `components/ProtectedRoute.jsx`, `PublicOnlyRoute.jsx`.
- `src/services/salonApplicationService.js` – list / getById / approve(id, revision) / reject(id, revision, reason) / photoBlob.
- `src/services/dashboardService.js` – stats, recent (latest activity pehle), oldest pending.
- `src/hooks/useApplicationReview.jsx` – approve/reject confirm dialogs, toasts, `409 STALE_REVISION` / `INVALID_STATE` par data dobara load.
- `src/components/PrivatePhoto.jsx` – private photo ko auth ke saath blob ki tarah fetch karta hai (seedha `<img src>` nahi chalega).
- `src/components/ui/` – Button, StatusBadge, StatCard, ConfirmDialog etc.

---

## 4. Backend (super admin ke liye)

Layering: route → controller → service → repository → model. Response format:
- Success: `{ success: true, message, data }`
- Error: `{ success: false, error: { code, message } }`

### Auth
- `POST /api/admin/login` → `{ admin, tokens: { accessToken, refreshToken } }`
- `POST /api/admin/logout` (body: refreshToken)
- `GET /api/admin/me`
- `POST /auth/refresh-token` (body: `{ refreshToken }`) → naya `accessToken`
- Baaki saare `/api/admin/*` routes par `authenticate` + role `ADMIN` lagta hai (role DB se dobara check hota hai).
- Admin account banane ke liye: `cd backend; npm run create-admin`.

### Dashboard
`GET /api/admin/dashboard/stats` → `{ total, pending, approved, rejected, notStarted, applications: { draft, pending, approved, rejected } }`

Pending/Approved/Rejected sirf unhi salons ko ginte hain jin ki `submittedAt` set ho (list ke barabar). Drafts alag.

### Salon applications
| Endpoint | Detail |
|---|---|
| `GET /api/admin/salon-applications` | Query: `status=PENDING\|APPROVED\|REJECTED\|ALL`, `search`, `page`, `limit` (max 50). Pending sab se purani pehle. Returns `{ applications[], pagination }` |
| `GET /api/admin/salon-applications/:id` | Poori detail: address, phone, type, description, amenities, location/coordinates, openingHours, policy, `submittedRevision`, `missingFields`, photos, rejectionReason, reviewedBy, `reviewHistory`, owner (name, email, phone, full CNIC, isPhoneVerified, registeredAt) |
| `GET /api/admin/salon-applications/:id/photos/:assetId/content` | Photo ki bytes (auth zaroori) |
| `PATCH /api/admin/salon-applications/:id/approve` | Body `{ revision }` |
| `PATCH /api/admin/salon-applications/:id/reject` | Body `{ revision, rejectionReason }` (3–500 chars) |

List item: `{ _id, approvalStatus, revision, name, area, city, submittedAt, reviewedAt, owner{ _id, name, phone, cnic(masked) } }`.

### Errors
| Code | HTTP | Matlab |
|---|---|---|
| `STALE_REVISION` | 409 | Owner ne application badal di; admin ne purana version dekha tha |
| `INVALID_STATE` | 409 | Application ab PENDING nahi |
| `SELF_APPROVAL_FORBIDDEN` | 403 | Admin apni hi salon approve nahi kar sakta |
| `NOT_FOUND` / 404 | 404 | Application mojood nahi / abhi submit nahi hui |

### Purane endpoints
`/api/admin/salon-requests*` purane owner-level flow ke hain, abhi backend mein hain. Naya admin frontend inhe use nahi karta.

### Business rules (data model)
- Branch hi application hai: `approvalStatus`, `revision` (har edit par barhta hai), `submittedAt`, `submittedRevision`, `reviewedAt`, `reviewedBy`, `rejectionReason`, `reviewHistory[]`.
- Decision `revision` ke saath hota hai (optimistic lock): sirf wahi version approve/reject hota hai jo admin ne dekha.
- Storefront photo **private** hai (sirf owner aur admin), cover/gallery photos approval ke baad public.
- Customer routes aur booking sirf APPROVED salon dikhate/lete hain.
- Owner ka pehla salon approve hone par owner-level flag (`salonApproval.status`) bhi APPROVED ho jata hai.

---

## 5. Test data

```bash
cd backend
node scripts/seedSalonApplications.js            # QA salons banata hai (safe to repeat)
node scripts/seedSalonApplications.js --remove   # sirf wohi hata deta hai
```
- 3 PENDING, 1 REJECTED, 1 DRAFT salon, 6 QA owners (`qa-owner-N@trimly-qa.com`, password script ke top par). Koi APPROVED nahi banta, to customers ko nahi dikhte.
- Ye **shared Atlas database** mein ja sakta hai (`.env` ka `MONGO_URI`). Sab data "QA" naam se pehchana jata hai.
- Purani salons jo `PENDING` hain par kabhi submit nahi hui, admin list mein nahi aatin aur customers ko bhi nahi dikhtin. Unhe `scripts/reconcileSalonApproval.js` se (pehle dry-run) theek karein.

---

## 6. Jaante hue chhote masle

- Dashboard ka "owners who have not started a salon" purane owner-level flag se count hota hai, purane owners kam dikha sakte hain.
- Tab counts page khulte waqt ek baar load hote hain.
- Browser Back par search box ka text purana reh sakta hai.
- Mobile (chhoti screen) layout ko poori tarah test nahi kiya gaya.

---

## 7. Git ki halat (is file ke waqt)

- `admin-web/` naya aur untracked folder hai (commit nahi hua).
- Backend mein ye uncommitted badlav hain: `repository/salonApplicationRepository.js` (stats count fix) aur `scripts/seedSalonApplications.js` (naya).
- Branch `main`, origin par push abhi nahi hua.
