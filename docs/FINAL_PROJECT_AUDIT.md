# HMS V6.6 (HMS_2.4) — Current Repository Audit

**Audit Date:** 2026-12-11
**Repository:** `Avaneesh-ravi/HMS_2.4` (Production URL: `https://hms-2-4.vercel.app`)
**Audited Remote Snapshot:** `origin/main` at `b03ff0c` after fetching `origin`
**Scope:** Tracked repository, code, tests, and docs. No live Supabase query or production database change was performed.

## 1. Current Baseline

| Area | Current repository state |
|---|---|---|---|
| Authentication | `login-ajax.js` checks stored hashes in `hospital_admin`/`system_admin`; backend verifies signed JWTs and hospital scope. |
| Application | Nine Vercel API routes, React/Vite SPA, per-hospital Form Builder persistence, feedback/reporting, and tenant-scoped data access. |
| Schema | `database_schema.sql` defines 18 canonical singular tables; it is not a complete runtime bootstrap for constraints, sequences, grants, or RLS. |
| Repository hygiene | The PII dump, historical migration scripts, intermediate phase reports, and generated `frontend_source/dist/` are not tracked. |
| Maintained docs | [README.md](../README.md), [TOI_DOCUMENT.md](../TOI_DOCUMENT.md), [AI_DEVELOPMENT_CONTEXT.md](../AI_DEVELOPMENT_CONTEXT.md), and the three retained reports in `docs/`. |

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
- **Database Schema & Runtime Setup:**
  - `database_schema.sql` defines 18 canonical singular table structures; it does not provision RLS, grants, sequences, or every runtime constraint/index.
  - No patient-data dump or historical `database_migration_*.sql` scripts are tracked. Do not treat the base schema as a full production bootstrap.
  - The legacy-table and read-only-role reports are historical assessments; their live database observations have not been independently rechecked in this audit.
- **Build Outputs:** `frontend_source/dist/` is generated and ignored. `frontend/` and `public/` contain synced production assets, with Vercel serving `public/`.
- **Automated Tests:** `tests/hms.test.mjs` runs with Node's test runner and mocked database calls. Current result: 32 passed, 1 skipped (the archived migration-file assertion), 0 failed.

---

## 3. Existing Functionality vs Incomplete Features / Planned Phase 2D Roadmap

### Working / Implemented (Verified via Code + Mocked Tests)
- Dynamic multi-hospital loading, search, portal login, and inactive-hospital blocking.
- Bilingual EN/TA patient wizard (`WelcomePage`, demographics, OP/IP dates, service ratings, Yes/No questions with `describeIssueTrigger`, suggestions, staff appreciations, referrals, review & submit).
- Parameterized UHID autofill (`/api/get-patient`) protected by JWT (`401`/`403` expiry cleanup in `App.tsx`).
- Transactional feedback submission isolating repeat visits on `feedback_submission` & `referral` and validating active, hospital-owned departments under `pg_advisory_xact_lock`.
- Admin Dashboard KPIs, responses filtering/sorting, department-wise analytics, CAPA Office Use saving (`404`/`403` guarded), drag-and-drop bilingual Form Builder, Branding Settings, CSV/Excel exports, and A4 Print views.

### Implemented Application Capabilities
- Dynamic multi-hospital selection, portal login, backend-verified sessions, and hospital-scoped UHID lookup.
- Bilingual feedback wizard with OP/IP visits, ratings, Yes/No answers, referral, suggestions, and staff appreciations.
- Admin overview, response/report tabs, office-use review, branding, and a Form Builder that persists questions and settings through hospital-scoped APIs.
- CSV/Excel export and print views; nine top-level Vercel API routes.

### Incomplete / Client-Only Features
- **Mobile & Email OTP Verification (`App.tsx:858-940`):** Comments explicitly state `// Mock send OTP`; `handleSendMobileOtp` / `handleSendEmailOtp` pre-fill `'111111'` in state and accept any 6-digit string locally with zero SMS/email gateway or server-side OTP verification.

---

## 4. Verification & Known Limits

- Repository tests: 32 passed, 1 skipped, 0 failed. The skipped assertion reads a historical migration file that is not tracked.
- API JavaScript syntax checks and the frontend TypeScript check passed in the repository verification run.
- This audit inspected code and committed documentation only; it did not query Supabase or verify browser E2E against a live deployment.
- Mobile/email OTP screens are mock client-side UI; there is no configured delivery or server-side OTP validation.

## 5. Database Security & Deployment

- The schema file defines 18 canonical singular tables and contains no RLS, policy, or grant statements. It also omits some runtime constraints and indexes expected by the API.
- The [read-only database-role report](PHASE_3A_READ_ONLY_DB_ROLE_SETUP.md) records a historical inspection where RLS was enabled on the 18 canonical tables with zero policies. For roles subject to RLS, that is default-deny. Its proposed `hms_readonly` grants/policies are explicitly for review only and were not executed; current live permissions require a fresh read-only check.
- `.env.example` contains placeholder `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, and `JWT_SECRET` values. `api/_lib/db.js` also supports `DATABASE_URL`. Keep separate credentials and signing secrets for Vercel Preview and Production.
- `vercel.json` maps API compatibility paths to the nine serverless functions and routes the SPA to `public/index.html`. Root `npm run build` rebuilds and syncs `frontend_source/` output to `frontend/` and `public/`.

## 6. Repository Cleanup

- The tracked tree excludes the patient-data dump, historical SQL migration files, `frontend_source/dist/`, and intermediate phase reports.
- `frontend_source/dist/` is generated and ignored. `frontend/` and `public/` are tracked synchronized deployment outputs; `public/` is served by Vercel.
- The maintained docs are [README.md](../README.md), [TOI_DOCUMENT.md](../TOI_DOCUMENT.md), [AI_DEVELOPMENT_CONTEXT.md](../AI_DEVELOPMENT_CONTEXT.md), [LEGACY_TABLE_REMOVAL_ASSESSMENT.md](LEGACY_TABLE_REMOVAL_ASSESSMENT.md), and [PHASE_3A_READ_ONLY_DB_ROLE_SETUP.md](PHASE_3A_READ_ONLY_DB_ROLE_SETUP.md).
