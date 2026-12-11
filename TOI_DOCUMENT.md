# Hospital Management System (HMS) - Patient Feedback & Analytics Platform
# Transfer of Information (TOI) & Technical Handover Document

---

## 1. Executive Summary & Purpose

The **Hospital Management System (HMS) Patient Feedback & Analytics Platform** is a web application engineered to capture, aggregate, analyze, and act upon multi-departmental inpatient (IP) and outpatient (OP) patient experiences in real time across multiple hospitals.

### Key Objectives & Implemented Features
- **Bilingual Patient Engagement**: Mobile-responsive feedback collection flow with live switching between **English** and **தமிழ் (Tamil)**.
- **Strict Data Validation & Integrity**: Conditional OP/IP field requirements, JWT-authenticated UHID patient auto-lookup (`/api/get-patient`), RFC email format checks, and per-visit OP/IP history on `feedback_submission`. OTP screens are mock client-side UI only; there is no configured SMS/email delivery or server-side OTP verification.
- **Administrative Action & Compliance**: Hospital-scoped Admin Dashboard (`AdminDashboard.tsx`) featuring KPI overview, searchable/filterable feedback responses, complaint investigation & resolution (`complaint_review`), dynamic bilingual Form Builder (drag-and-drop question ordering, emoji/star rating modes, card colors, conditional `'Describe Issue'` triggers), hospital branding settings, 3-section CSV/Excel export (`export.service.ts`), and full-width A4 print reports (`printService.ts`).
- **JWT Session Security & DB-Only Authentication**: Server-side authentication against PostgreSQL (`hospital_admin` and `system_admin` tables) using `bcryptjs` password hashes and HMAC-SHA256 JSON Web Tokens (JWT) delivered via `HttpOnly` cookies and `Authorization: Bearer` headers.
- **Cloud Serverless Architecture**: React 18 + TypeScript SPA (`frontend_source/`) served via **Vercel** with **Node.js Serverless Functions** (`api/*.js`) connected to **Supabase PostgreSQL**.

---

## 2. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend Framework** | React 18 + TypeScript + Vite 6 | Component-driven, strict-typed SPA UI (`frontend_source/`) |
| **Styling & Design** | Tailwind CSS v4 + Lucide Icons | Responsive interface, dynamic `--primary-color` theming, A4 print CSS |
| **Interactivity** | `@dnd-kit/core`, `@dnd-kit/sortable` | Drag-and-drop question ordering in Form Builder |
| **Charts & Notifications** | `recharts`, `sonner` | Dashboard charts and toast notifications |
| **Cloud Backend** | Vercel Node.js Serverless Functions (`api/*.js`) | 9 REST API endpoints + shared helpers in `api/_lib/` |
| **Authentication** | `jsonwebtoken` + `bcryptjs` | Signed HS256 JWTs (`HttpOnly` cookies + Bearer) and bcrypt verification |
| **Database** | PostgreSQL (Supabase with SSL pooling via `pg`) | `database_schema.sql` lists 18 canonical table definitions; live constraints, sequences, grants, and RLS are environment-managed |
| **Build & Asset Sync** | `frontend_source/sync-dist.js` | Syncs compiled Vite bundle (`dist/`) to `frontend/` and `public/` |
| **Development Platform** | **Google Antigravity IDE** | Engineered and maintained with Google DeepMind's agentic AI IDE |

---

## 3. Codebase Directory Structure & Module Reference

```plaintext
HMS_V6.6/
├── api/                                             # Vercel Node.js Serverless API (9 functions; Hobby limit = 12)
│   ├── _lib/                                        # Shared server helpers (ignored as routes by Vercel `_` prefix)
│   │   ├── auth.js                                  # JWT sign/verify, CORS allowlist, cookie parser, requireAdminAuth()
│   │   ├── db.js                                    # PostgreSQL pg.Pool connector (DATABASE_URL w/ SSL norm or DB_*)
│   │   ├── request.js                               # Dynamic DB hospital lookup (`resolveHospitalIdFromDb`) & body parsers
│   │   └── store.js                                 # In-memory container helper
│   ├── get-hospitals.js                             # GET  Active hospital list & branding from `hospital` table
│   ├── get-patient.js                               # GET  [Portal/Admin JWT] UHID patient lookup scoped by hospital_id
│   ├── get-questions.js                             # GET  Dynamic rating/yesno questions, triggers, colors & departments
│   ├── get-responses.js                             # GET  [Admin JWT] Hospital-scoped responses, ratings, referrals & CAPA
│   ├── login-ajax.js                                # POST/GET DB-only login, JWT issuance, session check & logout
│   ├── save-branding.js                             # POST [Admin JWT] Updates `hospital` name, contact, address & logo
│   ├── save-office-use.js                           # POST [Admin JWT] Upserts `complaint_review` & marks `Reviewed` (404/403)
│   ├── save-questions.js                            # POST [Admin JWT] Syncs questions, triggers, colors, departments & layout
│   └── submit-feedback.js                           # POST Transactional insert of patient, submission, ratings, yes/no & referral
├── frontend_source/                                 # Primary React + TypeScript + Vite source (`strict: true`)
│   ├── src/
│   │   ├── app/
│   │   │   ├── components/
│   │   │   │   ├── admin/                           # AdminHeader.tsx, AdminSidebar.tsx, OfficeUseModal.tsx
│   │   │   │   ├── figma/                           # ImageWithFallback.tsx
│   │   │   │   ├── ui/                              # Reusable Radix / shadcn-style UI primitives
│   │   │   │   ├── AdminDashboard.tsx               # Admin overview, responses, analytics, report, branding, form builder
│   │   │   │   ├── EmojiRating.tsx                  # 1-5 emoji rating widget
│   │   │   │   ├── FeedbackCard.tsx                 # Card wrapper supporting dynamic background colors
│   │   │   │   ├── HospitalSelection.tsx            # Dynamic hospital search & portal login screen
│   │   │   │   ├── PageTitle.tsx                    # Section heading component
│   │   │   │   ├── ProgressSteps.tsx                # Multi-step wizard stepper
│   │   │   │   ├── SelectableCard.tsx               # Referral choice card
│   │   │   │   ├── StarRating.tsx                   # 1-5 star rating widget
│   │   │   │   ├── ThreeStateToggle.tsx             # Binary/trinary toggle control
│   │   │   │   ├── ToggleSwitch.tsx                 # Boolean switch control
│   │   │   │   └── WelcomePage.tsx                  # Welcome view component
│   │   │   └── App.tsx                              # Root coordinator: session check, patient wizard & admin modal
│   │   ├── services/
│   │   │   ├── api.service.ts                       # Shared Auth headers, 500/404 handling & HTTP client helpers
│   │   │   ├── export.service.ts                    # Structured 3-section CSV & Excel (.xls) export
│   │   │   ├── printService.ts                      # A4 full-width executive print generator
│   │   │   └── index.ts                             # Barrel export
│   │   ├── types/                                   # admin.types.ts, feedback.types.ts, office-use.types.ts, index.ts
│   │   └── styles/                                  # Tailwind CSS v4, theme.css, datepicker.css, print rules
│   ├── sync-dist.js                                 # Copies `dist/` into `frontend/` and `public/`
│   └── vite.config.ts                               # Vite build configuration
├── tests/
│   └── hms.test.mjs                                 # Node test suite (API isolation, repeat visits, CORS, SSL config)
├── frontend/                                        # Synced production static build output
├── public/                                          # Synced production static build output (served by Vercel)
├── docs/                                            # Current audit, legacy-table assessment & DB-role setup notes
├── .env.example                                     # Template for required server environment variables
├── package.json                                     # Root dependencies (`pg`, `bcryptjs`, `jsonwebtoken`), tests & build
├── sync-frontend.js                                 # Root wrapper invoking `frontend_source/sync-dist.js`
├── vercel.json                                      # URL rewrites (`.php` -> `.js`, SPA fallback) & Cache-Control headers
├── database_schema.sql                              # Base table definitions for 18 canonical tables
├── AI_DEVELOPMENT_CONTEXT.md                        # Architecture, invariants & AI prompt context
└── TOI_DOCUMENT.md                                  # This handover & verification document
```

### Key Module Dependencies
- **`App.tsx`** depends on `HospitalSelection.tsx`, `AdminDashboard.tsx`, `FeedbackCard.tsx`, `EmojiRating.tsx`, `StarRating.tsx`, `ProgressSteps.tsx`, shared `types/`, and `services/api.service.ts` (`fetchHospitalsList`, `fetchSessionStatus`, `fetchQuestionsConfig`, `fetchPatientLookup`, `loginAccount`, `logoutAccount`, `submitFeedbackForm`).
- **`AdminDashboard.tsx`** depends on `admin/AdminHeader.tsx`, `admin/AdminSidebar.tsx`, `admin/OfficeUseModal.tsx`, `services/export.service.ts`, `services/printService.ts`, `services/api.service.ts`, `@dnd-kit/*`, `recharts`, and sends authenticated JWT requests (`Authorization: Bearer` + `credentials: 'include'`) to `/api/get-responses`, `/api/save-questions`, `/api/save-branding`, and `/api/save-office-use`.
- **`api/*.js`** depend on `api/_lib/db.js` (`pg`), `api/_lib/auth.js` (`jsonwebtoken`), `api/_lib/request.js` (`resolveHospitalIdFromDb`, `parseRequestBody`), and `bcryptjs` (in `login-ajax.js`).

### Repository Cleanup
- The tracked repository contains no patient-data dump, historical migration scripts, intermediate phase reports, or generated `frontend_source/dist/` output. The three maintained summary reports remain under `docs/`.
- `frontend_source/dist/` is generated by the Vite build and ignored; `frontend/` and `public/` contain synchronized deployment assets, with Vercel serving `public/`.
- `database_schema.sql` defines the canonical singular tables only. The legacy-table assessment records a historical read-only observation of duplicate plural tables; it does not establish their current live status. No SQL cleanup is performed by this repository documentation.
- `HMS_V2.2/` is excluded from Git by `.gitignore` and is not part of the active Vercel application.

---

## 4. Authentication, Authorization & Multi-Hospital Isolation

### Two-Tier JWT Session Flow
1. **Portal Access (`HospitalSelection.tsx` -> `POST /api/login-ajax` with `login_type: 'portal'`)**:
   - Dynamically loads only `Active` hospitals from `GET /api/get-hospitals` and resolves hospital IDs/slugs/codes against PostgreSQL via `resolveHospitalIdFromDb()`.
   - Verifies user identifier (`username`, `email`, or `mobile`) and password strictly against `hospital_admin` or `system_admin` in PostgreSQL using `bcryptjs` (with timing-safe legacy SHA-256 verification and automatic upgrade to bcrypt on login).
   - Enforces hospital ownership and active hospital status: a hospital admin for Hospital 1 cannot unlock Hospital 2, and inactive hospitals are rejected.
   - Signs a **Portal JWT** (`scope: 'portal'`, `hospital_id`, `role`) stored in an `HttpOnly` cookie (`hms_portal_token`) and `sessionStorage.hms_portal_token`.
   - Unlocks the patient feedback form (`/?hospital_id=<hospital_slug_or_id>`) and authorizes UHID auto-lookup (`/api/get-patient`) without granting Admin Dashboard write access.
2. **Admin Panel Access (`App.tsx` Admin Modal -> `POST /api/login-ajax` with `login_type: 'admin'`)**:
   - Clicking **Admin Panel** on the patient form prompts for admin credentials.
   - On successful database authentication, issues an **Admin JWT** (`scope: 'admin'`, `hospital_id`, `role`) stored in an `HttpOnly` cookie (`hms_admin_token`) and `sessionStorage.hms_admin_token`.
3. **Backend Route Protection (`api/_lib/auth.js`)**:
   - `requireAdminAuth()` validates the Admin JWT from `Authorization: Bearer <token>` or the `hms_admin_token` cookie on `/api/get-responses`, `/api/save-questions`, `/api/save-branding`, and `/api/save-office-use`.
   - `api/get-patient.js` validates either a Portal JWT or Admin JWT (`401` if unauthenticated, `403` cross-hospital unless `SUPER_ADMIN`).
   - Returns `401 Unauthorized` when missing/invalid/expired, and `403 Forbidden` if a Hospital Admin attempts to access or modify another `hospital_id` (only `SUPER_ADMIN` can access across hospitals).
4. **URL Tampering & Session Verification (`GET /api/login-ajax?action=session`)**:
   - On page load with `?hospital_id=...`, `App.tsx` validates the signed JWT on the backend rather than trusting editable `sessionStorage` or `localStorage` values.
5. **Back to Form vs Full Logout**:
   - **Back to Form**: Calls `POST /api/login-ajax?action=logout-admin` and clears `hms_admin_token`, returning to the patient form while keeping the portal session active.
   - **Logout**: Calls `POST /api/login-ajax?action=logout`, clearing both `hms_admin_token` and `hms_portal_token` cookies and resetting to Hospital Selection.

---

## 5. PostgreSQL Database Schema (18 Canonical Tables)

The checked-in `database_schema.sql` defines 18 canonical singular table structures. It is not a complete runtime bootstrap: it does not provision RLS, grants, sequences, or all constraints and indexes expected by API operations. Historical migration scripts are not tracked. Verify the target database through an approved, read-only process before deployment; applying this base file alone is not sufficient.

| Table | Purpose | Key Columns |
|---|---|---|
| `hospital` | Registered hospital profiles & branding | `hospital_id` (PK, IDENTITY), `hospital_code`, `slug`, `name`, `address1`, `address2`, `mobile`, `email`, `logo`, `status` |
| `hospital_admin` | Per-hospital admin credentials (`bcrypt`) | `hospital_admin_id`, `hospital_id`, `admin_name`, `email`, `username`, `mobile`, `password_hash`, `role`, `status` |
| `system_admin` | Global Super Admin credentials (`bcrypt`) | `admin_id`, `admin_name`, `email`, `username`, `password_hash`, `role`, `status` |
| `department` | Active/inactive departments per hospital; the API validates hospital ownership and uses a transaction lock for General Care creation | `department_id`, `department_code`, `department_name`, `hospital_id`, `is_active` |
| `patient` | Patient demographics; the runtime upsert expects `uq_patient_uhid`, which is not declared in the checked-in base schema | `patient_id`, `patient_uuid`, `uhid`, `first_name`, `age`, `gender`, `mobile`, `p_email`, `address`, `city`, `pin_code`, `hospital_id` |
| `feedback_form` | Per-hospital form layout & theme config | `feedback_form_id`, `hospital_id`, `layout_mode`, `combine_pages`, `theme_color`, `font_size`, `show_title_labels`, `departments` |
| `rating_question` | Rating questions (`rating_grade` = `emoji\|#hex` or `star\|#hex`) | `question_id`, `question_tag`, `question_text_en`, `question_text_ta`, `rating_grade`, `hospital_id`, `active`, `status` |
| `feedback_form_rating_question` | Maps active rating questions & order to a form | `id`, `feedback_form_id`, `question_id`, `display_order`, `status` |
| `yesno_question` | Yes/No questions + `describe_issue_trigger` (`no`/`yes`/`both`/`never`) | `yesno_question_id`, `question_en`, `question_ta`, `hospital_id`, `status`, `describe_issue_trigger` |
| `feedback_form_yesno_question` | Maps active Yes/No questions & order to a form | `id`, `feedback_form_id`, `yesno_question_id`, `display_order`, `status` |
| `feedback_submission` | Master feedback submission with per-visit OP/IP fields | `submission_id`, `patient_id`, `hospital_id`, `department_id`, `feedback_form_id`, `submission_date`, `visit_type`, `op_no`, `op_date`, `ip_no`, `admission_date`, `discharge_date`, `status` |
| `ratings` | Individual 1–5 scores; `submission_id` supports visit-scoped ratings when present | `rating_id`, `submission_id`, `question_id`, `feedback_form_id`, `hospital_id`, `patient_id`, `rating`, `created_at` |
| `yesno_answer` | Yes (`1`) / No (`0`) answers + issue `remarks` | `yesno_answer_id`, `yesno_question_id`, `patient_id`, `submission_id`, `feedback_form_id`, `hospital_id`, `answer`, `remarks` |
| `suggestion` | Patient improvement suggestions | `suggestion_id`, `submission_id`, `patient_id`, `hospital_id`, `suggestion_text` |
| `appreciation` | Staff appreciation entries | `appreciation_id`, `submission_id`, `person_name`, `department`, `comments` |
| `complaint_review` | Office Use review, CAPA & incharge sign-off | `review_id`, `submission_id`, `review_comments`, `review_date`, `corrective_action`, `preventive_action`, `incharge_name` |
| `referral` | Referral source metadata; submissions are associated by `submission_id` when available | `referral_id`, `submission_id`, `patient_id`, `referral_source`, `referral_other_text` |
| `device_binding` | Device-to-hospital binding metadata | `device_id`, `hospital_id`, `bound_by_admin_id`, `bound_at` |

---

## 6. API Endpoints Reference

| Endpoint | Method | Auth Required | Description |
|---|---|---|---|
| `/api/login-ajax` | `POST` | Public (validates DB credentials) | Authenticates `hospital_admin` / `system_admin` via DB `bcrypt`, sets `HttpOnly` JWT cookies, returns token |
| `/api/login-ajax?action=session` | `GET` | JWT Cookie / Bearer | Verifies portal & admin JWT session state |
| `/api/login-ajax?action=logout-admin` | `POST` | None | Clears `hms_admin_token` cookie (used by **Back to Form**) |
| `/api/login-ajax?action=logout` | `POST` | None | Clears both portal & admin JWT cookies |
| `/api/get-hospitals` | `GET` | Public | Lists active hospitals & branding from `hospital` table |
| `/api/get-patient` | `GET` | **Portal or Admin JWT** (`401`/`403` cross-hospital check) | Pre-fills patient info by `uhid` + `hospital_id` |
| `/api/get-questions` | `GET` | Public (hospital-scoped via DB) | Returns active rating/yesno questions, card colors, `describe_issue_trigger`, departments & form settings |
| `/api/submit-feedback` | `POST` | Public (hospital & active-dept validated) | Transactional insert into `patient`, `feedback_submission`, `ratings`, `yesno_answer`, `referral`, `suggestion`, `appreciation` |
| `/api/get-responses` | `GET` | **Admin JWT** | Returns hospital-scoped submissions, ratings, yes/no answers, referrals & `complaint_review` data |
| `/api/save-questions` | `POST` | **Admin JWT** | Persists Form Builder questions, card colors, `describe_issue_trigger`, departments & layout |
| `/api/save-branding` | `POST` | **Admin JWT** | Updates hospital branding & logo in `hospital` table |
| `/api/save-office-use` | `POST` | **Admin JWT** (`404`/`403` ownership check) | Upserts `complaint_review` & marks `feedback_submission.status = 'Reviewed'` |

---

## 7. Vercel, Supabase RLS, Pooling & Environment Configuration

### A. Supabase Configuration, Pooling & RLS Design
1. **Connection Precedence & SSL Handling (`api/_lib/db.js`)**:
   - `getPool()` prioritizes `DATABASE_URL` when set, falling back to `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASS` only when `DATABASE_URL` is absent.
   - `getDatabaseUrlSslConfig()` strips `sslmode` and `ssl` query parameters from `DATABASE_URL` (unless `sslmode=disable` or `ssl=false`/`0` is explicitly set) before passing `{ connectionString, ssl: { rejectUnauthorized: false } }` to `pg.Pool`. This prevents `pg` v8.23+ (`pg-connection-string`) from overwriting `rejectUnauthorized: false` with `{}` and triggering `SELF_SIGNED_CERT_IN_CHAIN` against Supabase pooler certificates.
   - **IPv4 vs. IPv6 Network Guidance (Vercel Serverless)**: Direct Supabase database hosts (`db.<project_ref>.supabase.co:5432`) resolve to IPv6 only, whereas Vercel Serverless Functions execute on IPv4-compatible AWS runtimes. Cloud `DATABASE_URL` / `DB_HOST` values in Vercel must point to the **Supabase Session/Transaction Pooler host** (`*.pooler.supabase.com`, port `5432` or `6543`).
2. **Row Level Security (RLS) & Access Model**:
   - `database_schema.sql` contains no RLS, policy, or grant statements. The read-only inspection documented in [PHASE_3A_READ_ONLY_DB_ROLE_SETUP.md](docs/PHASE_3A_READ_ONLY_DB_ROLE_SETUP.md) reported RLS enabled on all 18 canonical tables with zero policies at the time of inspection. That is default-deny for roles subject to RLS, but it does not describe the current live database unless rechecked.
   - The role and policy SQL in that report is marked **FOR REVIEW ONLY** and was not executed. This document does not assert an active `service_role` policy or current live grants. Verify permissions read-only in the target Supabase project before relying on them.
3. **Database Initialization & Schema Changes**:
   - The tracked schema is a table-structure reference, not a seed dump or complete deployment bootstrap. It does not configure RLS/grants or provide the historical migration chain. No patient-data dump or `database_migration_*.sql` files are tracked.
   - The API includes compatibility checks for optional visit and submission-link columns. Provision any required constraints, indexes, sequences, RLS, and grants through a separately reviewed, environment-specific database change process.

### B. Required Environment Variables & Environment Isolation
Configure environment variables in **Vercel Project Settings -> Environment Variables** (or a gitignored `.env` file locally — see `.env.example`), strictly separating **Production** and **Preview (Staging)**:

| Variable | Scope | Purpose |
|---|---|---|
| `DATABASE_URL` | Per Environment (Preview vs Production) | Primary PostgreSQL pooler URI (`*.pooler.supabase.com`). Takes precedence over `DB_*` when set |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` | Legacy / Production fallback | Used by `api/_lib/db.js` only when `DATABASE_URL` is unset |
| `JWT_SECRET` | **Required in every environment** | Independent strong random secret (32+ chars) per environment used to sign/verify HS256 JWTs |
| `ALLOWED_ORIGINS` | Optional | Comma-separated additional CORS origins trusted by `api/_lib/auth.js` |

**Security & Isolation Rules**:
- **Environment Isolation**: Keep Production Supabase credentials scoped exclusively to Vercel **Production**, and Staging Supabase `DATABASE_URL` + `JWT_SECRET` scoped exclusively to **Preview** so preview tests cannot read/mutate Production data.
- **No `JWT_SECRET` Fallback Reliance**: Set an explicit 32+ character `JWT_SECRET` in both Production and Preview so `api/_lib/auth.js` never derives signing keys from database credentials.
- **No `VITE_*` Secrets**: Never prefix server secrets with `VITE_`; Vite embeds `VITE_*` values into client JavaScript bundles.
- **Zero Hardcoded Credentials / PII**: Do not embed credentials, connection strings, or patient PII inside application code or build artifacts.

### C. Vercel Deployment Configuration (`vercel.json`)
- **Build Command** (`package.json`): `npm run vercel-build` installs `frontend_source` dependencies, runs `vite build`, and executes `sync-dist.js` to populate `public/` and `frontend/`.
- **Serverless Function Limit (Vercel Hobby = 12)**:
  - `api/` contains **9** serverless function files (`get-hospitals.js`, `get-patient.js`, `get-questions.js`, `get-responses.js`, `login-ajax.js`, `save-branding.js`, `save-office-use.js`, `save-questions.js`, `submit-feedback.js`).
  - Shared backend utilities (`auth.js`, `db.js`, `request.js`, `store.js`) MUST remain inside `api/_lib/` (the leading `_` prevents Vercel from counting them as routes).
- **Rewrites & Cache Headers**:
  - `vercel.json` maps legacy `.php` paths (e.g. `/api/backend/ajax/get-questions.php`) to `/api/*.js` and routes all non-API paths to `/public/index.html`.
  - Global `Cache-Control: no-cache, no-store, must-revalidate` prevents stale JS bundle caching across deployments.

---

## 8. Local Development Setup

1. Install **Node.js LTS (v18+)** and **Git**.
2. Clone the repository and install root + frontend dependencies:
   ```bash
   git clone https://github.com/Avaneesh-ravi/HMS_2.4.git
   cd HMS_2.4
   npm install
   npm --prefix frontend_source install
   ```
3. Copy `.env.example` to `.env` and fill in your staging/local Supabase pooler connection (`DATABASE_URL` or `DB_*`) and `JWT_SECRET`.
4. Build the frontend bundle and run the automated test suite:
   ```bash
   npm run build
   npm test
   ```
5. Run locally with Vercel CLI (`vercel dev`) to serve both the Vite frontend and `/api/*.js` functions together, or run `npm --prefix frontend_source run dev` for UI-only hot reload.
