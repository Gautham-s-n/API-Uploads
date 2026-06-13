# BeeForce Operator Panel

Internal web UI for batch paycode updates, single-employee timecard audits, and tenant/system configuration against the BeeForce SaaS platform.

Built with **React 19 + TypeScript + Vite** on the frontend and an **Express proxy server** that handles OAuth, API forwarding, and local config storage.

---

## Quick Start

### Prerequisites

- Node.js 18+
- npm

### Development (recommended)

Run both processes in separate terminals:

```bash
# Terminal 1 — API proxy & config server (port 3001)
npm run proxy

# Terminal 2 — Vite dev server (port 5173)
npm run dev
```

Open **http://localhost:5173**. Vite proxies `/api/*` requests to the backend.

### Production

```bash
npm run build
npm start
```

Serves the built SPA and API from **http://localhost:3001** (or `PORT` env var).

---

## Application Workflow

```mermaid
flowchart TD
    A[Login Page] -->|OAuth via /api/auth| B[Authenticated Session]
    B --> C{Navigation}
    C --> D[Batch Paycode Upload]
    C --> E[Employee Registry Lookup]
    C --> F[Admin Settings]

    D --> D1[Upload CSV/XLSX]
    D1 --> D2[Validate & dedupe rows]
    D2 --> D3[Run concurrent batch updates]
    D3 --> D4[Monitor console & export results]

    E --> E1[Search by employee + date]
    E1 --> E2[View timecard & paycode]
    E2 --> E3[Manual paycode correction]

    F --> F1[Manage tenants CRUD]
    F --> F2[Save system defaults]
```

### 1. Login

1. Select a **tenant environment** from the dropdown (loaded from `config/tenants.json`).
2. Enter BeeForce **username** and **password**.
3. Click **Sign In**.

The proxy authenticates against the tenant’s OAuth endpoint and resolves the correct `basicAuth` header from config. If no tenants are configured, a manual Base URL field is shown instead.

Theme can be toggled (dark/light) before or after login. The choice is stored in `localStorage` under `operator-theme`.

### 2. Batch Paycode Upload

Primary workflow for bulk timecard paycode corrections.

| Step | Action |
|------|--------|
| 1 | Download the Excel template (includes a live paycode reference sheet) |
| 2 | Fill in `externalNumber`, `attendanceDate (yyyy-mm-dd)`, and `paycode_id` |
| 3 | Drag & drop or browse for `.csv`, `.xlsx`, or `.xls` |
| 4 | Review record count and duplicate warnings |
| 5 | Tune **Concurrent Workers**, **Version Retry Limit**, and **API Retry Delay** |
| 6 | Click **Start Updates** — pause, resume, or abort as needed |
| 7 | Export `success.csv` / `failed.csv` or **Retry Failures Only** |

**Processing rules:**

- Records are grouped by `attendanceDate` and processed **date-by-date** (sequential across dates).
- Within each date, updates run **concurrently** up to the worker limit.
- Each record: fetch timecard → POST paycode update with version → retry on stale-version conflicts.
- Invalid rows and duplicate `(externalNumber + date)` pairs are removed at upload time.

**Required spreadsheet columns:**

| Column | Description |
|--------|-------------|
| `externalNumber` | Employee external ID |
| `attendanceDate` | Date in `yyyy-mm-dd` format |
| `paycode_id` | Integer paycode ID |

### 3. Employee Registry Lookup

Single-employee audit and manual correction.

| Step | Action |
|------|--------|
| 1 | Enter **Employee Number** and **Attendance Date** in the right sidebar |
| 2 | Click **Search Employee & Timecard** |
| 3 | Review employee details and current paycode on the left |
| 4 | Enter a new **Paycode ID** and submit if a timecard entry exists |
| 5 | Follow the **Activity History** console for API steps |

If the employee or timecard entry is missing, the UI shows a clear alert — paycodes cannot be applied without an existing timecard row.

### 4. Admin Settings

Manage environments and defaults without editing JSON by hand.

**Tenant Configuration**

- View all tenants in a table (`name`, `baseUrl`, `basicAuth`)
- **Add Tenant** / **Edit** / **Delete** via modal dialog
- **Save Tenants** persists to `config/tenants.json`

**System Settings**

| Setting | Purpose |
|---------|---------|
| Default Theme | Initial theme for new users (dark/light) |
| Default Workers | Suggested concurrent worker count |
| Default Retry Limit | Version-conflict retry attempts |
| Default Retry Delay | Seconds between API retries |

Saved to `config/settings.json`.

---

## UI Changes Summary

Recent UI/UX updates consolidated into this release:

### Global shell (`App.tsx`)

- **BeeForce Operator** header with pill navigation across three pages
- User chip with initials, active-session indicator, and sign-out
- Dark/light theme toggle (navbar + login page)
- Page header with icon, title, and description per route

### Batch Paycode Upload — layout restructure

| Before | After |
|--------|-------|
| Upload sidebar on the **left** | Upload & tuning on the **right** (380px sticky column) |
| Analytics/console on the **right** | Metrics, console, and charts on the **left** (main area) |
| Metrics in 2×2 grid | **4-up horizontal row** (`repeat(4, 1fr)`) with 2×2 fallback on narrow screens |

Left column structure:

1. **Metrics row** — Successes, Failures, Throughput, ETA/Elapsed
2. **Monitor grid** — Operator Console + Run Analytics (bar chart, exports, error aggregation)

Right column structure:

1. **File Source** — dropzone, template download, progress, start/pause/abort
2. **Performance Tuning** — worker/retry sliders

### Login page

- Manual Base URL input replaced with **tenant dropdown** from `/api/config/tenants`
- Fallback text input when no tenants exist
- Theme toggle on login screen

### Admin page (new)

- Full **tenant CRUD** table with modal create/edit
- **System settings** panel with theme segment control and sliders
- Reload, save, and inline success/error alerts

### Employee Registry Lookup — layout & light mode

- Matches batch page pattern: **wide main area left**, **sticky search sidebar right** (380px)
- Results + paycode update form grouped on the left; activity console below
- Shared console styling (removed hardcoded log colors)
- Fixed CSS variable references (`--border-default`, status aliases)

### Light mode polish

- Status colors tuned for white backgrounds (alerts, badges, connection indicators)
- Form inputs, selects, dropzones, and sliders — clearer borders and hover states
- Metric cards, data rows, charts, and file preview — improved contrast and shadows
- Navbar and footer — cleaner glass/surface treatment

### Responsive behavior

- Below ~1024px, dashboard and lookup grids collapse to a single column
- On batch page, the upload panel moves **above** analytics for mobile-friendly flow

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│  Browser (React SPA)                                    │
│  ├── LoginPage                                          │
│  ├── BatchUpdatePage                                    │
│  ├── EmployeeLookupPage                                 │
│  └── AdminPage                                          │
└──────────────────────┬──────────────────────────────────┘
                       │ /api/*
┌──────────────────────▼──────────────────────────────────┐
│  Express Proxy (server.js) — port 3001                  │
│  ├── POST /api/auth              OAuth token exchange   │
│  ├── GET/POST /api/proxy/*       BeeForce API proxy     │
│  ├── GET/POST /api/config/*      Local JSON config      │
│  └── Static dist/ (production)                          │
└──────────────────────┬──────────────────────────────────┘
                       │
┌──────────────────────▼──────────────────────────────────┐
│  BeeForce SaaS (per-tenant baseUrl)                     │
└─────────────────────────────────────────────────────────┘
```

### Key modules

| Path | Role |
|------|------|
| `src/App.tsx` | Session, routing, theme, shell layout |
| `src/pages/BatchUpdatePage.tsx` | Bulk upload & concurrent processing |
| `src/pages/EmployeeLookupPage.tsx` | Single-employee lookup & update |
| `src/pages/AdminPage.tsx` | Tenant & settings management |
| `src/pages/LoginPage.tsx` | Authentication UI |
| `src/common/TokenManager.ts` | OAuth token lifecycle |
| `src/common/api.ts` | Retry-aware API helper |
| `src/common/utils.ts` | Row validation, dedupe, formatting |
| `server.js` | Proxy, auth, config persistence |
| `config/tenants.json` | Tenant environments |
| `config/settings.json` | System defaults |

### API endpoints (local proxy)

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/auth` | OAuth password grant |
| GET | `/api/proxy/employees` | Employee search |
| GET | `/api/proxy/timecards` | Fetch timecards |
| POST | `/api/proxy/timecards` | Update timecard paycode |
| GET | `/api/proxy/paycodes` | List paycodes (template) |
| GET/POST | `/api/config/tenants` | Read/write tenants |
| GET/POST | `/api/config/settings` | Read/write settings |

All proxy calls include `Authorization: Bearer <token>` and `X-Target-Base-Url` from the active session.

---

## Project Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Vite dev server with HMR |
| `npm run proxy` | Start Express proxy only |
| `npm start` | Production server (build + serve) |
| `npm run build` | TypeScript check + Vite production build |
| `npm run preview` | Preview production build |
| `npm run lint` | ESLint |

---

## Configuration Files

### `config/tenants.json`

```json
[
  {
    "id": "default",
    "name": "BeeForce Lab Tech",
    "baseUrl": "https://saas-beeforce.labour.tech",
    "basicAuth": "Basic ..."
  }
]
```

### `config/settings.json`

```json
{
  "defaultTheme": "dark",
  "defaultWorkers": 5,
  "defaultRetryLimit": 3,
  "defaultRetryDelay": 2
}
```

These files are auto-created with defaults on first server start if missing.

---

## Design System

Styling lives in `src/index.css`:

- **Dark theme** (default) — deep surfaces, electric violet primary, glass navbar
- **Light theme** — toggled via `body.light-theme` class
- Shared components: `.card-panel`, `.console-panel`, `.metrics-grid`, `.form-input`, `.btn-*`, `.alert-*`
- Fonts: Inter (UI), JetBrains Mono (code/URLs)

---

## License

Licensed for internal corporate operations.
