# HMS V6.6 (HMS_2.4) — Complete Stage 1 Project Audit & Stage 2 Configuration Assessment

**Audit Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4` (Production URL: `https://hms-2-4.vercel.app`)  
**Workspace:** `C:\xampp\htdocs\HMS_V6.6\`  
**Branch / Base Commit:** `main` @ `8fb1f09` (Backup branch: `backup/before-hms-corrections`)  
**Stage Scope:** Strictly read-only repository audit (zero application source, test, schema, or migration files modified; zero SQL executed; zero commits, pushes, or deployments).

---

## 1. Completed Phases & Current Baseline

| Phase | Scope | Current Status | Key Verification Report |
|---|---|---|---|
| **Phase 1** | Full-stack repository inspection, issue inventory, backup branch (`backup/before-hms-corrections`), correction roadmap | **COMPLETED** | [HMS_AUDIT_REPORT.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/HMS_AUDIT_REPORT.md), [HMS_CORRECTION_PLAN.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/HMS_CORRECTION_PLAN.md) |
| **Phase 2A** | Fixed 8-col/7-val SQL bug in `save-questions.js`, centralized `api/_lib/request.js`, added `ratings.submission_id` migration (`database_migration_phase2a_ratings.sql`), persisted `op_date` & `why_choose_us`, sanitized DB errors, removed premature HTTP 200 fallbacks | **COMPLETED & VERIFIED** *(Mocked DB)* | [PHASE_2A_FINAL_SECURITY_REPORT.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2A_FINAL_SECURITY_REPORT.md) |
| **Phase 2B** | Removed 847 KB `real_db_data.ts` & 841 KB `fallback_data.js` patient PII datasets, removed hardcoded 3-hospital slug/ID assumptions, added active-hospital DB validation (`resolveHospitalIdFromDb`), dynamic UHID lookup + JWT `401`/`403` handling, hospital-scoped `localStorage` keys, TypeScript checks (`tsc --noEmit`) | **COMPLETED & VERIFIED** *(Mocked DB)* | [PHASE_2B_FINAL_VERIFICATION_REPORT.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2B_FINAL_VERIFICATION_REPORT.md) |
| **Phase 2C** | Repeat-visit OP/IP snapshot & referral isolation (`database_migration_phase2c_visits_and_departments.sql`), `submit-feedback.js` strict active/hospital-scoped department validation + `pg_advisory_xact_lock`, `save-office-use.js` `404`/`403` enforcement, `get-responses.js` zero-referral legacy isolation, `AdminDashboard.tsx` dead `mockResponses` & static trend removal, restored & expanded `tests/hms.test.mjs` (`25/25`) | **APPROVED FOR PHASE 2D** *(Mocked DB; Live DB NOT VERIFIED)* | [PHASE_2C_FINAL_INDEPENDENT_REVIEW.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2C_FINAL_INDEPENDENT_REVIEW.md) |
| **Phase 2D** | Frontend consolidation (`App.tsx`/`AdminDashboard.tsx` type/API deduplication, unused `OfficeUseModal.tsx`, `strict` TS cleanup) — per `docs/HMS_CORRECTION_PLAN.md` | **NOT STARTED** | Pending user scope/approval |
| **Phase 2E / Closure** | Unused UI components/files hygiene, docs sync (`TOI_DOCUMENT.md`, `AI_DEVELOPMENT_CONTEXT.md`), staging PostgreSQL + E2E verification, deployment readiness | **NOT STARTED** | Pending staging DB & approval |

---

## 2. Folder Structure & Subsystem Architecture

- **`api/` (9 Top-Level Serverless Functions — within Vercel Hobby 12-function limit):**
  - `api/get-hospitals.js`: Lists active hospitals (`COALESCE(LOWER(TRIM(status)), 'active') = 'active'`).
  - `api/login-ajax.js`: DB-only `bcryptjs` login against `hospital_admin` & `system_admin`, auto-upgrades SHA-256 hashes, enforces active hospital status, issues HS256 JWTs (`hms_portal_token`, `hms_admin_token`) in `HttpOnly` cookies + JSON body; also handles `?action=session|logout|logout-admin`.
  - `api/get-questions.js`: Loads hospital metadata, `feedback_form` settings, active rating & Yes/No questions, and active departments dynamically.
  - `api/get-patient.js`: Authenticated (`portal` or `admin` JWT) parameterized UHID lookup scoped by `hospital_id`, merging latest `feedback_submission` visit fields (`ORDER BY submission_id DESC LIMIT 1`) when migrated.
  - `api/submit-feedback.js`: Transactional write (`patient` permanent demographics upsert, strict active/same-hospital `department` resolution under `pg_advisory_xact_lock`, per-visit `feedback_submission`, `ratings`, `yesno_answer`, `suggestion`, `appreciation`, and `referral`).
  - `api/get-responses.js`: Admin JWT (`requireAdminAuth`) hospital-scoped retrieval with `DISTINCT ON (fs.submission_id)`, isolated `ratings`/`referral`/`complaint_review` grouping, and `Date`/`ISO` `todayResponses`.
  - `api/save-questions.js`: Admin JWT atomic update of `feedback_form`, `department` active/inactive sync, `rating_question`, and `yesno_question` (`rating_grade`, `describe_issue_trigger`).
  - `api/save-branding.js`: Admin JWT hospital branding & logo updates in `hospital`.
  - `api/save-office-use.js`: Admin JWT `complaint_review` upsert & `feedback_submission` resolution (`404` non-existent, `403` cross-hospital, `RETURNING submission_id`).
- **`api/_lib/` (Underscore-prefixed helpers excluded from Vercel function quota):**
  - `auth.js`, `db.js`, `request.js`, `store.js`
- **`frontend_source/` (React 18.3.1 + TypeScript + Vite 6.3.5 + Tailwind CSS v4):**
  - `src/app/App.tsx` (`3,860` lines): Session verification (`?action=session`), hospital URL resolution, bilingual EN/TA switching, 4-step patient feedback wizard, OTP UI guards, pincode/city autofill, admin login modal.
  - `src/app/components/HospitalSelection.tsx` (`420` lines): Live DB hospital search + portal login modal.
  - `src/app/components/AdminDashboard.tsx` (`4,873` lines): Overview KPIs (real derived trends), Responses table, Analytics charts, Department/Overall Feedback Report, Branding Settings, Drag-and-drop Form Builder (`@dnd-kit/*`), inline Office Use modal.
  - `src/app/components/admin/`: `AdminSidebar.tsx`, `AdminHeader.tsx`, `OfficeUseModal.tsx` *(unused)*.
  - `src/app/components/ui/`: `46` `.tsx` UI primitive files *(all unused outside `ui/`)*.
  - `src/services/`: `api.service.ts` *(unused by components)*, `export.service.ts` (3-section CSV & Excel HTML), `printService.ts` (A4 report & single-record detail HTML print), `index.ts`.
  - `src/types/`: `admin.types.ts`, `feedback.types.ts`, `office-use.types.ts`, `index.ts`.
  - `sync-dist.js`: Cleans stale hashed assets and copies `dist/` to both `frontend/` and `public/`.
- **Build Outputs & Routing:**
  - `public/` (served by `vercel.json`) and `frontend/` (duplicate synced output).
  - `vercel.json`: Maps `/api/*` and legacy `/api/backend/*/*.php` URLs to `/api/*.js`, rewrites SPA paths to `/public/index.html`, sets `no-cache, no-store, must-revalidate`.
- **Database Schema & Migrations:**
  - `database_schema.sql`: 18 PostgreSQL tables (`public.*`).
  - `database_dump_with_data.sql`: Full seed dump (note: contains historical inactive duplicate `Neurology` IDs `14` & `15` for hospital `1`, handled safely by partial unique index).
  - `database_migration_cleanup.sql`: Legacy plural table drop (`feedbacks`, `patients`, `hospitals`) + bcrypt hash sync.
  - `database_migration_phase2a_ratings.sql`: Unexecuted migration adding nullable `ratings.submission_id` + FK + index.
  - `database_migration_phase2c_visits_and_departments.sql`: Unexecuted migration adding nullable `feedback_submission` OP/IP visit columns, `referral.submission_id` + FK + index, PL/pgSQL active-duplicate preflight check, and `idx_department_hospital_active_name_unique`.
- **Automated Tests:**
  - `tests/hms.test.mjs` (`1,313` lines, `25` tests across `6` suites via Node `--experimental-test-module-mocks`, last recorded run: `25/25` passing with mocked `pg` and DOM).

---

## 3. Existing Functionality vs Incomplete Features / Planned Phase 2D Roadmap

### Working / Implemented (Verified via Code + Mocked Tests)
- Dynamic multi-hospital loading, search, portal login, and inactive-hospital blocking.
- Bilingual EN/TA patient wizard (`WelcomePage`, demographics, OP/IP dates, service ratings, Yes/No questions with `describeIssueTrigger`, suggestions, staff appreciations, referrals, review & submit).
- Parameterized UHID autofill (`/api/get-patient`) protected by JWT (`401`/`403` expiry cleanup in `App.tsx`).
- Transactional feedback submission isolating repeat visits on `feedback_submission` & `referral` and validating active, hospital-owned departments under `pg_advisory_xact_lock`.
- Admin Dashboard KPIs, responses filtering/sorting, department-wise analytics, CAPA Office Use saving (`404`/`403` guarded), drag-and-drop bilingual Form Builder, Branding Settings, CSV/Excel exports, and A4 Print views.

### Planned Phase 2D Items (`docs/HMS_CORRECTION_PLAN.md` — Not Yet Started)
1. **Frontend Consolidation & Type Safety:**
   - Remove local duplicate interfaces in `App.tsx` (lines `70-111`) and `HospitalSelection.tsx` (lines `4-14`); import from `src/types/`.
   - Consolidate duplicated inline `getApiUrl()` helpers (`9` occurrences across `App.tsx`, `AdminDashboard.tsx`, `HospitalSelection.tsx`) into `src/services/api.service.ts` (which is currently dead code with `0` imports).
   - Resolve `OfficeUseModal.tsx` duplication: `AdminDashboard.tsx:14` imports `OfficeUseModal`, yet renders a separate duplicate inline modal at `AdminDashboard.tsx:4550-4680`.
   - Enable stricter TypeScript checks cleanly (`frontend_source/tsconfig.json:14` currently has `"strict": false`) without breaking `App.tsx` or `AdminDashboard.tsx`.
2. **Optional Phase 2E Repo Hygiene (Requires Explicit Approval):**
   - `46` unused Radix/shadcn UI primitives in `frontend_source/src/app/components/ui/` (`UI_IMPORTS:0` across active files), plus unused npm dependencies in `frontend_source/package.json` (`@mui/material`, `@mui/icons-material`, `bootstrap`, `react-router`, `canvas-confetti`, etc. — verify `recharts` usage vs unused entries), and root `devDependencies` (`puppeteer-core`, `pdf-lib`).
   - Duplicate synced `frontend/` vs `public/` directories (`vercel.json` serves `public/index.html`).
   - Gitignored local snapshot `HMS_V2.2/` and non-runtime root PDFs/prompt markdown files.
   - Documentation sync for [TOI_DOCUMENT.md](file:///c:/xampp/htdocs/HMS_V6.6/TOI_DOCUMENT.md) (`lines 43, 73, 97, 99`) and [AI_DEVELOPMENT_CONTEXT.md](file:///c:/xampp/htdocs/HMS_V6.6/AI_DEVELOPMENT_CONTEXT.md) (`lines 37, 51`), which still mention deleted `fallback_data.js`, `real_db_data.ts`, and static 3-hospital assumptions.

### Incomplete / Client-Only Features
- **Mobile & Email OTP Verification (`App.tsx:858-940`):** Comments explicitly state `// Mock send OTP`; `handleSendMobileOtp` / `handleSendEmailOtp` pre-fill `'111111'` in state and accept any 6-digit string locally with zero SMS/email gateway or server-side OTP verification.

---

## 4. Technical Debt, Known Defects & Security Observations

| Severity | Finding | Location & Evidence | Impact & Notes |
|---|---|---|---|
| **HIGH (Operational / Release Gate)** | **Live PostgreSQL & Browser E2E unverified; pending Phase 2A & 2C migrations unexecuted** | `database_migration_phase2a_ratings.sql`, `database_migration_phase2c_visits_and_departments.sql` | Without applying migrations on PostgreSQL, `ratings.submission_id`, per-visit `feedback_submission` columns, `referral.submission_id`, `fk_referral_submission`, and `idx_department_hospital_active_name_unique` do not exist in live schema. *(APIs degrade gracefully via `information_schema.columns` checks, but full Phase 2A/2C isolation requires running migrations.)* |
| **MEDIUM (Multi-Instance Cache)** | **In-memory serverless cache can serve stale Form Builder config on warm Lambda containers** | `api/_lib/store.js`, `api/get-questions.js:25-36`, `api/save-questions.js:280-287`, `api/save-branding.js:60` | `save-questions.js` writes to DB then populates `SAVED_QUESTIONS_BY_HOSPITAL[hospitalId]`; `get-questions.js` returns that warm container cache immediately before querying PostgreSQL. Across multiple Vercel containers or direct SQL updates, one container can serve stale config. |
| **MEDIUM (CORS Policy)** | **Permissive origin reflection with `Access-Control-Allow-Credentials: true`** | `api/get-patient.js:13-14`, `api/get-responses.js:6-7`, `api/login-ajax.js:46-47`, `api/save-branding.js:7-8`, `api/save-office-use.js:6-7`, `api/save-questions.js:7-8` | Setting `Access-Control-Allow-Origin` to any incoming `req.headers.origin` alongside `Access-Control-Allow-Credentials: true` weakens cross-origin boundary guarantees; should use an explicit origin allowlist (`ALLOWED_ORIGINS` / same-origin host). |
| **LOW / MEDIUM (Retry Logic)** | **HTTP `500` DB failure triggers duplicate retry request on Vercel** | `App.tsx:1462-1485`, `AdminDashboard.tsx:717, 1022, 1119, 1258, 1385` | Fetch loops break on `ok` or `4xx != 404`, so an HTTP `500` from `/api/...` falls through and calls the `.php` URL (which `vercel.json` rewrites to the exact same `.js` function), creating duplicate failing POST/GET invocations. |
| **LOW (Schema Query Consistency)** | **`api/get-questions.js:149` uses `is_active = true` without `COALESCE`; `save-office-use.js:90-102` runs inline DDL** | `api/get-questions.js:149`, `api/save-office-use.js:90-102` | `get-questions.js:149` omits `COALESCE(is_active, true) = true` used in `get-responses.js:55` and `submit-feedback.js:228`. `save-office-use.js:90-102` still executes `CREATE TABLE IF NOT EXISTS complaint_review` per write. |
| **LOW (Error Observability & Hygiene)** | **`68` empty `catch` blocks (`catch (_) {}`); unused TypeScript/dependency mismatches** | `App.tsx`, `AdminDashboard.tsx`, `HospitalSelection.tsx`, `frontend_source/package.json:76-80` | `frontend_source/package.json` specifies `typescript: ^7.0.2` (TypeScript 7 native preview installed) and `@types/react: ^19.2.17` alongside `react: 18.3.1`. Root `package.json` contains unused `puppeteer-core` and `pdf-lib`. `AdminDashboard.tsx:4629` still contains `"e.g. Dr. Ramesh Kumar / Quality Manager"` placeholder text. |

---

## 5. Database Dependencies & Deployment Risks

1. **PostgreSQL Constraint Dependency (`uq_patient_uhid`):** `api/submit-feedback.js:268` relies on `ON CONFLICT ON CONSTRAINT uq_patient_uhid`; verify in staging/production whether `uq_patient_uhid` is composite `(hospital_id, uhid)` or global `(uhid)`, as `hospital_id = EXCLUDED.hospital_id` updates hospital association on conflict if `uq_patient_uhid` is global.
2. **Primary Key Sequence Defaults:** `database_schema.sql` dumps `NOT NULL` PK columns without `SERIAL`/`IDENTITY` DDL inline; ensure staging/production sequences (`feedback_submission_submission_id_seq`, `department_department_id_seq`, `patient_patient_id_seq`, `referral_referral_id_seq`, etc.) exist and are synced above `MAX(id)`.
3. **Maintenance Window Index Check:** Before running `database_migration_phase2c_visits_and_departments.sql` in staging/production, ensure no pre-existing duplicate active department names exist (the built-in PL/pgSQL `DO $$` preflight aborts cleanly if any exist without deleting data).

---

## 6. Stage 2 Readiness — Staging Database Inspection & Required Configuration

### Local Staging Environment Status
- `.env` file present: **No** (`False`)
- `.env.local` / `.env.staging` files present: **No** (`False`)
- `process.env.DATABASE_URL`: **Not set** (`False`)
- `process.env.STAGING_DATABASE_URL`: **Not set** (`False`)
- `process.env.DB_HOST`: **Not set** (`False`)

No staging PostgreSQL database is configured in the current workspace or environment. Per safety rules, no credentials were invented and production was **not** touched.

### Exact Configuration Required for Stage 2 Live Verification

To run Stage 2 live PostgreSQL & E2E verification safely against a **non-production staging database**:

1. **Create a Dedicated Staging PostgreSQL Database** (Supabase staging project or isolated Neon/local PostgreSQL 15+ instance — **never** point Stage 2 at the production `DATABASE_URL`).
2. **Provision Local `.env` (gitignored via `.gitignore`) with Staging Credentials:**
   ```dotenv
   # Option A: Full PostgreSQL connection string (SSL required on Supabase/Neon)
   DATABASE_URL=postgresql://<staging_user>:<staging_password>@<staging_host>:5432/postgres

   # Option B: Individual PG variables read by api/_lib/db.js
   DB_HOST=<staging_host>
   DB_PORT=5432
   DB_NAME=postgres
   DB_USER=<staging_user>
   DB_PASS=<staging_password>

   # Strong random HS256 secret (minimum 16+ chars, 32+ recommended)
   JWT_SECRET=<staging_random_32plus_char_secret>
   ```
3. **Initialize & Migrate Staging Schema in Order:**
   1. Load base schema + seed data (`database_schema.sql` or anonymized staging snapshot).
   2. Run `database_migration_cleanup.sql` (if starting from legacy dump).
   3. Run `database_migration_phase2a_ratings.sql`.
   4. Run `database_migration_phase2c_visits_and_departments.sql` (verify PL/pgSQL preflight passes and `idx_department_hospital_active_name_unique`, `fk_referral_submission`, `feedback_submission` OP/IP columns are created).
4. **Live Verification Targets Once Staging Env Is Provided:**
   - Start `vercel dev` (or local serverless harness with staging `.env`) + Playwright/browser E2E across:
     - Active hospital selection -> Portal login -> UHID lookup (`200`/`401`/`403`) -> Repeat UHID feedback submissions (Visit 1 OP vs Visit 2 IP with distinct referrals & zero-referral Visit 2).
     - Concurrent `'General Care'` submissions confirming `pg_advisory_xact_lock` + `idx_department_hospital_active_name_unique` produce 1 row.
     - Admin login -> Overview KPIs -> Responses -> Office Use CAPA save (`200`/`404`/`403`) -> CSV/Excel/Print isolation -> Form Builder & Branding persistence across cold restart.

---

## 7. Questions / Scope Clarifications Required Before Proceeding Past Stage 1

*(Note: Your request ended at Stage 2 `"Document the exact configuration required"` — remaining Stages 3+ were truncated in the prompt.)*

Please confirm before any code edits, migrations, or deployments begin:
1. **Staging DB Credentials / Instructions:** Will you provide a local/staging `DATABASE_URL` in `.env` for Stage 2 live PostgreSQL verification, or should Stage 2 remain documented as environment-blocked?
2. **Phase 2D Scope:** Should we proceed with **Phase 2D frontend consolidation** (`api.service.ts` adoption, removing duplicated `getApiUrl()`/`interfaces`, resolving `OfficeUseModal.tsx` duplication, strict TypeScript cleanup) and **CORS / warm-cache (`store.js`) hardening**?
3. **Phase 2E Hygiene & OTP:** Should unused starter UI components (`46` unused files in `ui/`), duplicate `frontend/` folder, outdated `TOI_DOCUMENT.md`/`AI_DEVELOPMENT_CONTEXT.md` references, and client-mocked OTP UI (`App.tsx:858-940`) be cleaned up or left untouched?
4. **Git & Deployment Authorization:** Keep all changes uncommitted locally for review until explicit authorization is given for staging/production SQL migrations, `git commit`/`push`, and Vercel deployment.
