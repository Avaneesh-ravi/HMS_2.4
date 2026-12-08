# Hospital Management System (HMS) - Patient Feedback & Analytics Platform
# Transfer of Information (TOI) & Technical Handover Document

---

## 1. Executive Summary & Purpose

The **Hospital Management System (HMS) Patient Feedback & Analytics Platform** is a web application engineered to capture, aggregate, analyze, and act upon multi-departmental inpatient (IP) and outpatient (OP) patient experiences in real time across multiple hospitals.

### Key Objectives & Implemented Features
- **Bilingual Patient Engagement**: Mobile-responsive feedback collection flow with live switching between **English** and **தமிழ் (Tamil)**.
- **Strict Data Validation & Integrity**: Conditional OP/IP field requirements, UHID patient auto-lookup (`/api/get-patient`), RFC email format checks, and 6-digit OTP verification UI guards.
- **Administrative Action & Compliance**: Hospital-scoped Admin Dashboard (`AdminDashboard.tsx`) featuring KPI overview, searchable/filterable feedback responses, complaint investigation & resolution (`complaint_review`), dynamic bilingual Form Builder (drag-and-drop question ordering, emoji/star rating modes, card colors, conditional `'Describe Issue'` triggers), hospital branding settings, 3-section CSV/Excel export (`export.service.ts`), and full-width A4 print reports (`printService.ts`).
- **JWT Session Security & DB-Only Authentication**: Server-side authentication against PostgreSQL (`hospital_admin` and `system_admin` tables) using `bcryptjs` password hashes and HMAC-SHA256 JSON Web Tokens (JWT) delivered via `HttpOnly` cookies and `Authorization: Bearer` headers.
- **Cloud Serverless Architecture**: React 18 + TypeScript SPA (`frontend_source/`) served via **Vercel** with **Node.js Serverless Functions** (`api/*.js`) connected to **Supabase PostgreSQL**.

---

## 2. Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Frontend Framework** | React 18 + TypeScript + Vite 6 | Component-driven, type-safe SPA UI (`frontend_source/`) |
| **Styling & Design** | Tailwind CSS v4 + Lucide Icons | Responsive interface, dynamic `--primary-color` theming, A4 print CSS |
| **Interactivity** | `@dnd-kit/core`, `@dnd-kit/sortable` | Drag-and-drop question ordering in Form Builder |
| **Charts & Notifications** | `recharts`, `sonner` | Dashboard charts and toast notifications |
| **Cloud Backend** | Vercel Node.js Serverless Functions (`api/*.js`) | 9 REST API endpoints + shared helpers in `api/_lib/` |
| **Authentication** | `jsonwebtoken` + `bcryptjs` | Signed HS256 JWTs (`HttpOnly` cookies + Bearer) and bcrypt verification |
| **Database** | PostgreSQL (Supabase with SSL pooling via `pg`) | Normalized relational tables for hospitals, patients, forms, and feedback |
| **Build & Asset Sync** | `frontend_source/sync-dist.js` | Syncs compiled Vite bundle (`dist/`) to `frontend/` and `public/` |
| **Development Platform** | **Google Antigravity IDE** | Engineered and maintained with Google DeepMind's agentic AI IDE |

---

## 3. Codebase Directory Structure & Module Reference

```plaintext
HMS_V6.6/
├── api/                                  # Vercel Node.js Serverless API (9 functions; Hobby limit = 12)
│   ├── _lib/                             # Shared server helpers (ignored as routes by Vercel `_` prefix)
│   │   ├── auth.js                       # JWT sign/verify, cookie parser, requireAdminAuth() middleware
│   │   ├── db.js                         # PostgreSQL pg.Pool connector (reads DB_* or DATABASE_URL env vars)
│   │   ├── fallback_data.js              # Read-only fallback response dataset if DB is unreachable
│   │   └── store.js                      # In-memory container cache for active serverless lifecycle
│   ├── get-hospitals.js                  # GET  Active hospital list & branding from `hospital` table
│   ├── get-patient.js                    # GET  UHID patient auto-lookup from `patient` table
│   ├── get-questions.js                  # GET  Dynamic rating/yesno questions, triggers, colors & departments
│   ├── get-responses.js                  # GET  [Admin JWT] Hospital-scoped responses, ratings & complaint reviews
│   ├── login-ajax.js                     # POST/GET DB-only login, JWT issuance, session check & logout
│   ├── save-branding.js                  # POST [Admin JWT] Updates `hospital` name, contact, address & logo
│   ├── save-office-use.js                # POST [Admin JWT] Upserts `complaint_review` & marks `Reviewed`
│   ├── save-questions.js                 # POST [Admin JWT] Syncs questions, triggers, colors, departments & layout
│   └── submit-feedback.js                # POST Ingests patient, submission, ratings, yes/no, suggestions & appreciations
├── frontend_source/                      # Primary React + TypeScript + Vite source
│   ├── src/
│   │   ├── app/
│   │   │   ├── components/
│   │   │   │   ├── admin/                # AdminHeader.tsx, AdminSidebar.tsx, OfficeUseModal.tsx
│   │   │   │   ├── figma/                # ImageWithFallback.tsx
│   │   │   │   ├── ui/                   # Reusable Radix / shadcn-style UI primitives
│   │   │   │   ├── AdminDashboard.tsx    # Admin overview, responses, analytics, report, branding, form builder
│   │   │   │   ├── EmojiRating.tsx       # 1-5 emoji rating widget
│   │   │   │   ├── FeedbackCard.tsx      # Card wrapper supporting dynamic background colors
│   │   │   │   ├── HospitalSelection.tsx # Welcome search & portal login screen
│   │   │   │   ├── PageTitle.tsx         # Section heading component
│   │   │   │   ├── ProgressSteps.tsx     # Multi-step wizard stepper
│   │   │   │   ├── SelectableCard.tsx    # Referral choice card
│   │   │   │   ├── StarRating.tsx        # 1-5 star rating widget
│   │   │   │   ├── ThreeStateToggle.tsx  # Binary/trinary toggle control
│   │   │   │   ├── ToggleSwitch.tsx      # Boolean switch control
│   │   │   │   └── WelcomePage.tsx       # Welcome view component
│   │   │   ├── App.tsx                   # Root coordinator: session check, patient wizard & admin modal
│   │   │   └── real_db_data.ts           # Default hospital seed data & offline fallback questions
│   │   ├── services/
│   │   │   ├── api.service.ts            # Auth headers & HTTP client helpers
│   │   │   ├── export.service.ts         # Structured 3-section CSV & Excel (.xls) export
│   │   │   ├── printService.ts           # A4 full-width executive print generator
│   │   │   └── index.ts                  # Barrel export
│   │   ├── types/                        # admin.types.ts, feedback.types.ts, office-use.types.ts, index.ts
│   │   └── styles/                       # Tailwind CSS v4, theme.css, datepicker.css, print rules
│   ├── sync-dist.js                      # Copies `dist/` into `frontend/` and `public/`
│   └── vite.config.ts                    # Vite build configuration
├── frontend/                             # Synced production static build output
├── public/                               # Synced production static build output (served by Vercel)
├── .env.example                          # Template for required server environment variables
├── package.json                          # Root dependencies (`pg`, `bcryptjs`, `jsonwebtoken`) & build scripts
├── sync-frontend.js                      # Root wrapper invoking `frontend_source/sync-dist.js`
├── vercel.json                           # URL rewrites (`.php` -> `.js`, SPA fallback) & Cache-Control headers
├── database_schema.sql                   # Clean PostgreSQL schema (18 active tables, no duplicate plural tables)
├── database_dump_with_data.sql           # Clean schema + seed & historical data with bcrypt admin hashes
├── database_migration_cleanup.sql        # One-time SQL migration to drop unused tables & upgrade DB hashes
├── AI_DEVELOPMENT_CONTEXT.md             # Architecture, invariants & AI prompt context
└── TOI_DOCUMENT.md                       # This handover & verification document
```

### Key Module Dependencies
- **`App.tsx`** depends on `HospitalSelection.tsx`, `AdminDashboard.tsx`, `FeedbackCard.tsx`, `EmojiRating.tsx`, `StarRating.tsx`, `ProgressSteps.tsx`, `real_db_data.ts`, and calls `/api/login-ajax`, `/api/get-questions`, `/api/get-patient`, `/api/submit-feedback`.
- **`AdminDashboard.tsx`** depends on `admin/AdminHeader.tsx`, `admin/AdminSidebar.tsx`, `admin/OfficeUseModal.tsx`, `services/export.service.ts`, `services/printService.ts`, `services/api.service.ts`, `@dnd-kit/*`, `recharts`, and sends authenticated JWT requests (`Authorization: Bearer` + `credentials: 'include'`) to `/api/get-responses`, `/api/save-questions`, `/api/save-branding`, and `/api/save-office-use`.
- **`api/*.js`** depend on `api/_lib/db.js` (`pg`), `api/_lib/auth.js` (`jsonwebtoken`), `bcryptjs` (in `login-ajax.js`), and `api/_lib/store.js` / `api/_lib/fallback_data.js`.

### Obsolete / Unused Files Removed & Non-Runtime Folders
- **Removed obsolete/broken files**:
  - `router.php`, `backend/` (`backend/admin/login.php`, `backend/admin/dashboard.php`, `backend/config/database.php`), and `frontend_source/scratch.php` — legacy XAMPP PHP stubs referencing non-existent `api/router.php` and `api/backend/` paths; replaced completely by `api/*.js`.
  - `frontend/assets/css/style.css` and `frontend/assets/js/main.js` — unused legacy static files not referenced by `index.html`.
  - Unused duplicate database tables (`hospitals`, `patients`, `feedbacks`) — removed from `database_schema.sql`, `database_dump_with_data.sql`, and dropped via `database_migration_cleanup.sql`. Zero API handlers query them; the active tables are singular `hospital`, `patient`, and `feedback_submission`.
- **Archived / Non-Runtime Folders (safe to delete if not needed for historical reference)**:
  - `archive/test_scripts/`: Historical PHP/JS diagnostic scripts.
  - `HMS_V2.2/` (gitignored): Legacy snapshot folder.
  - `scratch/` and `screenshots/`: Local Puppeteer verification scripts and QA reference screenshots.

---

## 4. Authentication, Authorization & Multi-Hospital Isolation

### Two-Tier JWT Session Flow
1. **Portal Access (`HospitalSelection.tsx` -> `POST /api/login-ajax` with `login_type: 'portal'`)**:
   - Verifies user identifier (`username`, `email`, or `mobile`) and password strictly against `hospital_admin` or `system_admin` in PostgreSQL using `bcryptjs` (with automatic transparent upgrade of legacy SHA-256 hashes on login).
   - Enforces hospital ownership: a hospital admin for Hospital 1 cannot unlock Hospital 2.
   - Signs a **Portal JWT** (`scope: 'portal'`, `hospital_id`, `role`) stored in an `HttpOnly` cookie (`hms_portal_token`) and `sessionStorage.hms_portal_token`.
   - Unlocks the patient feedback form (`/?hospital_id=apl-8092`) without granting Admin Dashboard access.
2. **Admin Panel Access (`App.tsx` Admin Modal -> `POST /api/login-ajax` with `login_type: 'admin'`)**:
   - Clicking **Admin Panel** on the feedback form always prompts for admin credentials (so patients using the kiosk cannot access admin features).
   - On successful database authentication, issues an **Admin JWT** (`scope: 'admin'`, `hospital_id`, `role`) stored in an `HttpOnly` cookie (`hms_admin_token`) and `sessionStorage.hms_admin_token`.
3. **Backend Route Protection (`api/_lib/auth.js -> requireAdminAuth`)**:
   - All administrative endpoints (`/api/get-responses`, `/api/save-questions`, `/api/save-branding`, `/api/save-office-use`) validate the Admin JWT from `Authorization: Bearer <token>` or the `hms_admin_token` cookie.
   - Returns `401 Unauthorized` when missing/invalid/expired, and `403 Forbidden` if a Hospital Admin attempts to access or modify another `hospital_id` (only `SUPER_ADMIN` can access across hospitals).
4. **URL Tampering & Session Verification (`GET /api/login-ajax?action=session`)**:
   - On page load with `?hospital_id=...`, `App.tsx` validates the signed JWT on the backend rather than trusting editable `sessionStorage` or `localStorage` values.
5. **Back to Form vs Full Logout**:
   - **Back to Form**: Calls `POST /api/login-ajax?action=logout-admin` and clears `hms_admin_token`, returning to the patient form while keeping the portal session active.
   - **Logout**: Calls `POST /api/login-ajax?action=logout`, clearing both `hms_admin_token` and `hms_portal_token` cookies and resetting to Hospital Selection.

---

## 5. Actual PostgreSQL Database Schema (18 Active Tables)

The live database uses normalized relational tables (defined in `database_schema.sql`):

| Table | Purpose | Key Columns |
|---|---|---|
| `hospital` | Registered hospital profiles & branding | `hospital_id`, `hospital_code`, `slug`, `name`, `address1`, `address2`, `mobile`, `email`, `logo`, `status` |
| `hospital_admin` | Per-hospital admin credentials (`bcrypt`) | `hospital_admin_id`, `hospital_id`, `admin_name`, `email`, `username`, `mobile`, `password_hash`, `role`, `status` |
| `system_admin` | Global Super Admin credentials (`bcrypt`) | `admin_id`, `admin_name`, `email`, `username`, `password_hash`, `role`, `status` |
| `department` | Active/inactive departments per hospital | `department_id`, `department_code`, `department_name`, `hospital_id`, `is_active` |
| `patient` | Patient records (unique constraint `uq_patient_uhid`) | `patient_id`, `patient_uuid`, `uhid`, `first_name`, `age`, `gender`, `mobile`, `p_email`, `address`, `city`, `pin_code`, `op_no`, `ip_no`, `admission_date`, `discharge_date`, `hospital_id` |
| `feedback_form` | Per-hospital form layout & theme config | `feedback_form_id`, `hospital_id`, `layout_mode`, `combine_pages`, `theme_color`, `font_size`, `show_title_labels`, `departments` |
| `rating_question` | Rating questions (`rating_grade` = `emoji\|#hex` or `star\|#hex`) | `question_id`, `question_tag`, `question_text_en`, `question_text_ta`, `rating_grade`, `hospital_id`, `active`, `status` |
| `feedback_form_rating_question` | Maps active rating questions & order to a form | `id`, `feedback_form_id`, `question_id`, `display_order`, `status` |
| `yesno_question` | Yes/No questions + `describe_issue_trigger` (`no`/`yes`/`both`/`never`) | `yesno_question_id`, `question_en`, `question_ta`, `hospital_id`, `status`, `describe_issue_trigger` |
| `feedback_form_yesno_question` | Maps active Yes/No questions & order to a form | `id`, `feedback_form_id`, `yesno_question_id`, `display_order`, `status` |
| `feedback_submission` | Master feedback submission per visit | `submission_id`, `patient_id`, `hospital_id`, `department_id`, `feedback_form_id`, `submission_date`, `status` |
| `ratings` | Individual 1–5 scores linked to patient & question | `rating_id`, `question_id`, `feedback_form_id`, `hospital_id`, `patient_id`, `rating`, `created_at` |
| `yesno_answer` | Yes (`1`) / No (`0`) answers + issue `remarks` | `yesno_answer_id`, `yesno_question_id`, `patient_id`, `submission_id`, `feedback_form_id`, `hospital_id`, `answer`, `remarks` |
| `suggestion` | Patient improvement suggestions | `suggestion_id`, `submission_id`, `patient_id`, `hospital_id`, `suggestion_text` |
| `appreciation` | Staff appreciation entries | `appreciation_id`, `submission_id`, `person_name`, `department`, `comments` |
| `complaint_review` | Office Use review, CAPA & incharge sign-off | `review_id`, `submission_id`, `review_comments`, `review_date`, `corrective_action`, `preventive_action`, `incharge_name` |
| `referral` | Referral source metadata | `referral_id`, `patient_id`, `referral_source`, `referral_other_text` |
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
| `/api/get-patient` | `GET` | Public (form flow) | Pre-fills patient info by `uhid` + `hospital_id` |
| `/api/get-questions` | `GET` | Public (form flow) | Returns active rating/yesno questions, card colors, `describe_issue_trigger`, departments & form settings |
| `/api/submit-feedback` | `POST` | Public (form flow) | Transactional insert into `patient`, `feedback_submission`, `ratings`, `yesno_answer`, `suggestion`, `appreciation` |
| `/api/get-responses` | `GET` | **Admin JWT** | Returns hospital-scoped submissions, ratings, yes/no answers & `complaint_review` data |
| `/api/save-questions` | `POST` | **Admin JWT** | Persists Form Builder questions, card colors, `describe_issue_trigger`, departments & layout |
| `/api/save-branding` | `POST` | **Admin JWT** | Updates hospital branding & logo in `hospital` table |
| `/api/save-office-use` | `POST` | **Admin JWT** | Upserts `complaint_review` & marks `feedback_submission.status = 'Reviewed'` (enforces hospital ownership) |

---

## 7. Vercel, Supabase, Permissions & Environment Configuration

### A. Supabase Configuration, RLS & Access Permissions
1. **Connection Pooling (`pg`)**:
   - Serverless functions in `api/_lib/db.js` connect to Supabase PostgreSQL via SSL (`ssl: { rejectUnauthorized: false }`) using `pg.Pool` on session/pooler port `5432`.
2. **Row Level Security (RLS) Design**:
   - `database_schema.sql` enables RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`) on all 18 tables without permissive public `anon` policies.
   - **Why this is secure**: Direct browser queries using Supabase's public `anon` key via PostgREST are **denied by default** (zero policies for `anon` / `authenticated`).
   - All database reads/writes flow exclusively through Vercel Node.js serverless endpoints (`api/*.js`) connecting as the `postgres` owner role (which holds `BYPASSRLS`), while `api/_lib/auth.js` enforces JWT authentication and per-hospital authorization before querying/mutating admin data.
3. **Database Initialization & Migration**:
   - **New Database**: Run `database_dump_with_data.sql` in the Supabase SQL Editor (uses standard `CREATE TABLE` + `INSERT ... ON CONFLICT DO NOTHING`, compatible with the web SQL Editor).
   - **Existing Database**: Run `database_migration_cleanup.sql` once in the Supabase SQL Editor to drop the unused `feedbacks`, `patients`, and `hospitals` tables and upgrade `hospital_admin` / `system_admin` hashes to `bcrypt`.

### B. Required Environment Variables & Credential Management
Configure the following in **Vercel Project Settings -> Environment Variables** (and in a local `.env` file, which is gitignored via `.gitignore` — see `.env.example`):

| Variable | Required | Where Managed | Purpose |
|---|---|---|---|
| `DB_HOST` | Yes (or `DATABASE_URL`) | Vercel Env Vars / `.env` | Supabase pooler hostname (e.g. `aws-0-ap-northeast-1.pooler.supabase.com`) |
| `DB_PORT` | Yes (default `5432`) | Vercel Env Vars / `.env` | PostgreSQL port (`5432`) |
| `DB_NAME` | Yes (default `postgres`) | Vercel Env Vars / `.env` | Database name (`postgres`) |
| `DB_USER` | Yes (or `DATABASE_URL`) | Vercel Env Vars / `.env` | Supabase database role (`postgres.<project_ref>`) |
| `DB_PASS` | Yes (or `DATABASE_URL`) | Vercel Env Vars / `.env` | Supabase database password (**never commit to Git**) |
| `JWT_SECRET` | **Yes (Production)** | Vercel Env Vars / `.env` | Strong random secret (32+ chars) used to sign/verify HS256 JWTs |

**Security Rules for Keys & Credentials**:
- **No hardcoded secrets in source code**: `api/_lib/db.js` and `api/login-ajax.js` contain zero hardcoded passwords.
- **No `VITE_` prefix on secrets**: Never name any secret `VITE_*`, because Vite embeds `VITE_*` variables into public client-side JavaScript.
- **Password Rotation**: Admin passwords are stored only as `bcrypt` hashes inside PostgreSQL `hospital_admin` / `system_admin` and should be managed/rotated directly in the database.

### C. Vercel Deployment Configuration (`vercel.json`)
- **Build Command** (from root `package.json`): `npm run vercel-build` installs `frontend_source` dependencies, runs `vite build`, and executes `sync-dist.js` to populate `public/` and `frontend/`.
- **Serverless Function Limit (Vercel Hobby = 12)**:
  - `api/` currently has **9** serverless function files (`get-hospitals.js`, `get-patient.js`, `get-questions.js`, `get-responses.js`, `login-ajax.js`, `save-branding.js`, `save-office-use.js`, `save-questions.js`, `submit-feedback.js`).
  - Shared backend utilities (`auth.js`, `db.js`, `store.js`, `fallback_data.js`) MUST remain inside `api/_lib/` (the leading `_` prevents Vercel from deploying them as standalone serverless functions).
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
3. Copy `.env.example` to `.env` and fill in your Supabase credentials and `JWT_SECRET`.
4. Build the frontend bundle:
   ```bash
   npm run build
   ```
5. Run locally with Vercel CLI (`vercel dev`) to serve both the Vite frontend and `/api/*.js` functions together, or run `npm --prefix frontend_source run dev` for UI-only hot reload.
