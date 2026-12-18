# TRIMLY Super Admin (admin-web)

React web app for Trimly Super Admins to review **salon applications**. Each salon is reviewed on its own:
the admin checks the storefront photo, map pin and owner CNIC, then approves it (it becomes visible to
customers) or rejects it with a reason (the owner fixes the same application and resubmits).

Built with React 19, Vite, Tailwind CSS v4, React Router, Axios and Lucide icons. Colours match the Trimly mobile app.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
```

Needs Node 20.19+ and the Trimly backend (default `http://localhost:5000`). To use another backend copy
`.env.example` to `.env` and set `VITE_BACKEND_URL`. Production build: `npm run build`.

Create an admin account from `backend/`: `npm run create-admin -- --email admin@trimly.com --password "..."`.

## Screens

- **Dashboard** – waiting-review alert, status counts, status donut, "waiting longest" list, recent activity.
- **Salon applications** – tabs (Pending / Approved / Rejected / All), search, pagination, mobile cards.
- **Application review** – private storefront photo, salon details, map pin, opening hours, owner CNIC (full, for
  verification), review history, Approve / Reject.

## Backend endpoints used

`POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me`, `GET /api/admin/dashboard/stats`,
`GET /api/admin/salon-applications?status&search&page&limit`, `GET /api/admin/salon-applications/:id`,
`GET /api/admin/salon-applications/:id/photos/:assetId/content` (loaded with the admin token),
`PATCH /api/admin/salon-applications/:id/approve` `{ revision }`,
`PATCH /api/admin/salon-applications/:id/reject` `{ revision, rejectionReason }`.

The `revision` is the version the admin reviewed. If the owner changed the application meanwhile, the backend
answers `409 STALE_REVISION` and the screen reloads the new version.
