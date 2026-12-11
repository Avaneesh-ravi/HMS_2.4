# AI Development Context — HMS Patient Feedback & Analytics Platform

This document provides the architectural context, hard constraints, coding conventions, and prompt guidelines for AI coding assistants (such as **Google Antigravity IDE**) working on this repository.

---

## 1. System Architecture & Runtime Flow

- **Frontend**: Single Page Application (SPA) built with **React 18, TypeScript (strict mode), Tailwind CSS v4, Vite 6** inside `frontend_source/`.
- **Compiled Output**: Running `npm run build` at repo root runs `vite build` inside `frontend_source/` and executes `frontend_source/sync-dist.js`, which generates ignored `frontend_source/dist/` output and copies it to `frontend/` and `public/`. Those synced deployment assets are tracked; **never edit them directly** — edit `frontend_source/src/` and rebuild.
- **Backend**: Node.js (ESM) Serverless Functions inside `api/*.js`, hosted on **Vercel** (`vercel.json` rewrites `/api/*` and legacy `/api/backend/*/*.php` paths to `/api/*.js`).
- **Database**: **Supabase PostgreSQL** connected via `pg.Pool` in `api/_lib/db.js` (prioritizing `DATABASE_URL` with automatic SSL `rejectUnauthorized: false` preservation over legacy `DB_*` env vars).

```plaintext
Browser (public/index.html)
  ├── Public / Portal Flow
  │     ├── GET  /api/get-hospitals               (Active hospitals from DB)
  │     ├── GET  /api/get-questions               (Active hospital form, ratings, yes/no & depts)
  │     ├── GET  /api/get-patient                 ([Portal or Admin JWT] 401/403 hospital-scoped UHID lookup)
  │     └── POST /api/submit-feedback             (Transactional insert; per-visit & dept validation)
  └── Admin Flow (Admin JWT via HttpOnly Cookie + Bearer Header)
        ├── POST /api/login-ajax                  (DB-only bcrypt auth -> Portal + Admin JWT)
        ├── GET  /api/login-ajax?action=session   (JWT session inspection)
        ├── GET  /api/get-responses               ([Admin JWT] Hospital-scoped submissions, ratings, referrals & CAPA)
        ├── POST /api/save-questions              ([Admin JWT] Form builder questions, triggers, colors & depts)
        ├── POST /api/save-branding               ([Admin JWT] Hospital branding & logo)
        └── POST /api/save-office-use             ([Admin JWT] Upsert complaint_review w/ 404/403 ownership check)
```

---

## 2. Critical Engineering Invariants (Do Not Break)

### A. Vercel Hobby 12-Serverless-Function Limit
- Vercel Hobby allows **at most 12** serverless functions per deployment.
- `api/` currently contains **9** handler files.
- **Rule**: Put all shared backend utilities (`db.js`, `auth.js`, `request.js`, `store.js`) inside `api/_lib/` (underscore prefix prevents Vercel from counting them as routes). Combine sub-actions via query params (like `?action=session|logout|logout-admin` in `api/login-ajax.js`) rather than creating extra `.js` files in `api/`.

### B. Authentication & Security Boundaries
- **Zero Hardcoded Credentials or PII**: Never add plaintext passwords, fallback secret strings, client-side patient datasets, or hardcoded credential arrays to frontend (`App.tsx`, `HospitalSelection.tsx`) or backend (`api/login-ajax.js`, `api/_lib/db.js`).
- **DB-Only Auth**: `api/login-ajax.js` authenticates strictly against active `hospital_admin` and `system_admin` rows in PostgreSQL using `bcryptjs` (with timing-safe legacy SHA-256 verification and automatic upgrade to bcrypt on login).
- **Two Scopes of JWT**:
  - `scope: 'portal'` (`hms_portal_token` cookie + `Authorization: Bearer`): Unlocks the hospital's patient feedback form after login and authorizes `GET /api/get-patient`.
  - `scope: 'admin'` (`hms_admin_token` cookie + `Authorization: Bearer`): Required by `requireAdminAuth()` in `api/_lib/auth.js` for `/api/get-responses`, `/api/save-questions`, `/api/save-branding`, and `/api/save-office-use`.
- **Patient Form Admin Lock**:
  - Do **not** display a Logout button on the patient feedback form header (patients could tap it accidentally).
  - Clicking **Admin Panel** on the patient form must always require fresh admin credentials.
  - Clicking **Back to Form** inside `AdminDashboard.tsx` must clear `hms_admin_token` (`POST /api/login-ajax?action=logout-admin`) while preserving `hms_portal_token`.

### C. Multi-Hospital Data Isolation
- Hospitals are loaded dynamically from PostgreSQL `public.hospital` (`WHERE status = 'Active'`) and resolved via `resolveHospitalIdFromDb()` in `api/_lib/request.js` (supporting numeric `hospital_id`, `slug`, `hospital_code`, and exact `name`) — never hardcode hospital IDs or slugs.
- Inactive or nonexistent hospitals are rejected by `resolveHospitalIdFromDb()` across all endpoints.
- Every `hospital_admin` JWT is locked to its `hospital_id`; only `SUPER_ADMIN` (`system_admin`) can access across hospitals (`403 Forbidden` otherwise).
- Client `localStorage` keys for custom branding/questions/departments/office-use are strictly namespaced per hospital (`hms_questions_hospital_${hid}`, `hms_yesno_hospital_${hid}`, `hms_branding_hospital_${hid}`, `hms_saved_departments_hospital_${hid}`, `hms_office_use_hospital_${hid}`).

### D. Form Builder & Database Schema Conventions (Phase 2A / 2C)
- **Rating Questions (`rating_question.rating_grade`)**: Encodes both rating mode and card background color using pipe format: `emoji|#fef3c7` or `star|#f0fdfa`. APIs return both `cardColor` and `backgroundColor`.
- **Yes/No Questions (`yesno_question.describe_issue_trigger`)**: Valid values are `'no'`, `'yes'`, `'both'`, `'never'`. Both `api/save-questions.js` and `api/get-questions.js` must persist and map `describeIssueTrigger`.
- **Form Builder Persistence**: `api/save-questions.js` stores per-hospital form settings and question mappings in PostgreSQL; `api/get-questions.js` reloads the stored configuration. Keep each operation scoped to the resolved `hospital_id`.
- **Patient Upsert Without Overwriting Past Visits**: `api/submit-feedback.js` uses `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE ...` only for demographic fields, while storing per-visit details on `feedback_submission`. The `uq_patient_uhid` constraint is expected by the runtime but is not declared in the checked-in base schema; verify it exists in the target database before deployment.
- **Per-Submission Ratings & Referrals**: New submissions write explicit `submission_id` on both `ratings` (`fk_ratings_submission`) and `referral` (`fk_referral_submission`). `api/get-responses.js` isolates repeat visits by `submission_id` and never assigns unresolved `NULL` legacy referrals to newer visits.
- **Active Department Validation**: `api/submit-feedback.js` validates `department_id` ownership and active status inside a hospital-scoped advisory transaction lock (`pg_advisory_xact_lock`). The checked-in base schema does not declare partial unique index `idx_department_hospital_active_name_unique`; do not assume that database-level index is installed without a read-only check.
- **Canonical Singular Tables Only**: Always use the 18 canonical tables (`hospital`, `patient`, `feedback_submission`, etc.). Never re-introduce obsolete plural tables (`hospitals`, `patients`, `feedbacks`).

---

## 3. Coding Conventions

- **Backend (`api/*.js`)**: ES Modules (`"type": "module"` in root `package.json`), parameterized PostgreSQL queries (`$1`, `$2`, ... — never string-concatenate SQL inputs), origin-allowlisted CORS (`applyCorsHeaders` in `api/_lib/auth.js`), safe client error messages (never leak raw PG errors), and `getDatabaseUrlSslConfig()` in `api/_lib/db.js`.
- **Frontend (`frontend_source/src/`)**: TypeScript (`strict: true`) functional components using shared `src/types/` and `src/services/api.service.ts` helpers (`stopOnJsonServerError` to prevent HTTP 500 double-POST retries), Lucide icons, `sonner` toasts, bilingual `language === 'en' ? ... : ...` UI.
- **Verification**: Always run `npm test`, `npm --prefix frontend_source exec tsc -- --noEmit` (or `npx tsc --noEmit` inside `frontend_source/`), `node --check` on `api/**/*.js`, and `npm run build` after changes so `public/` and `frontend/` stay synced with `frontend_source/dist/`.

---

## 4. Recommended Prompts for Future AI Tasks

- **Adding a new admin API action**:
  > *"Add a new action to an existing endpoint in `api/` (do not exceed 12 total files in `api/`). Resolve hospitals dynamically via `resolveHospitalIdFromDb()` in `api/_lib/request.js`, protect with `requireAdminAuth(req, res, hospitalId)` from `api/_lib/auth.js`, use parameterized SQL via `api/_lib/db.js`, and send `Authorization: Bearer` + `credentials: 'include'` through `frontend_source/src/services/api.service.ts`."*
- **Modifying the Feedback Form or Form Builder**:
  > *"Update `frontend_source/src/app/App.tsx` and `AdminDashboard.tsx`, keeping EN/TA bilingual labels, hospital-scoped `localStorage` keys, `rating_grade` (`mode|color`), `describe_issue_trigger`, and per-visit `feedback_submission` isolation intact. Run `npm test`, TypeScript checks, and `npm run build` afterward to sync `public/` and `frontend/`."*
- **Database changes**:
  > *"Review `database_schema.sql` and the target database read-only first. The checked-in file defines table structures but not runtime grants/RLS or all constraints and indexes; prepare any required idempotent migration separately, obtain approval before applying it, preserve default-deny for public roles, and keep `api/submit-feedback.js` and `api/get-responses.js` aligned with the verified schema."*
