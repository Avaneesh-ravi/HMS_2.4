# HMS 2.4 — Phase 2C Implementation Report

**Date:** 2026-12-09  
**Repository:** `Avaneesh-ravi/HMS_2.4` (Workspace: `C:\xampp\htdocs\HMS_V6.6\`)  
**Branch:** `main` @ `8fb1f09` (Backup branch: `backup/before-hms-corrections`)  
**Phase:** Phase 2C — Dynamic Data & End-to-End Integration  

> **Confirmation:** No database schema changes were executed against any live database, and no `git commit`, `git push`, or deployment occurred.

---

## 1. Phase 2C Objectives

Verify and complete the end-to-end transition from hardcoded/static fallbacks and shared browser caches to reliable PostgreSQL-backed, hospital-isolated functionality across:
- Hospital selection, branding, and active-hospital validation.
- Patient lookup (`UHID`), portal/admin JWT enforcement, and atomic feedback submission.
- Dynamic bilingual (`en`/`ta`) question & department configuration.
- Admin dashboard loading/empty/error/retry states, Office Use (`CAPA`) persistence, and repeat-visit integrity.
- Excel/CSV exports, A4 print summaries, and repository-level repeatable automated tests.

---

## 2. Existing Issues Discovered During Phase 2C Inspection

Inspecting the post-Phase-2B codebase uncovered the following remaining integration and isolation gaps:

1. **Repeat-Visit Collisions & Dropped Submissions (`AdminDashboard.tsx`, `export.service.ts`, `printService.ts`):**
   - `deduplicateResponses` in `AdminDashboard.tsx` deduplicated by `uhid` (`if (uhid && !uhid.startsWith('uhid') && seenIds.has(uhid)) continue;`) and `name_mobile`, silently **dropping repeat feedback submissions from the same patient**.
   - `newSubs` reconciliation filtered against `fetchedUhids` instead of submission `id`.
   - `officeUseByResponse` lookups and writes in `AdminDashboard.tsx`, `export.service.ts`, and `printService.ts` checked `[r.uhid]` **before** `[String(r.id)]` and saved Office Use records under `[uhid]`, mixing complaint reviews across repeat visits by the same UHID; `filterOfficeUse` in `AdminDashboard.tsx` also ignored `res.id` and `res.officeUse`.
2. **Unscoped Global Browser Storage & Branding Staleness (`App.tsx`, `AdminDashboard.tsx`, `api.service.ts`):**
   - `officeUseByResponse` persisted to an unscoped global key `'hms_saved_office_use'` across hospitals.
   - `layoutMode` and `combinePages` fell back to / wrote unscoped `'hms_layout_mode'` and `'hms_combine_pages'` keys.
   - `filterResponsesByHospital` returned `true` for submissions missing `hospital_id`.
   - `AdminDashboard.tsx` gated DB branding refresh behind `localStorage.getItem('hms_has_custom_branding_hospital_${hid}') === 'true'`, risking stale branding over authoritative PostgreSQL `data.hospital` records.
   - `frontend_source/src/services/api.service.ts` contained a leftover hardcoded `'apollo-hospital'` default hospital slug fallback.
3. **False Optimistic Save & Unscoped UHID Resolution in Office Use (`AdminDashboard.tsx`, `api/save-office-use.js`):**
   - `AdminDashboard.tsx` displayed `toast.success(...)` before calling `/api/save-office-use`, fired duplicate unverified `fetch` loops, ignored non-OK HTTP responses, and did not handle `401` expiry on Admin API calls (`get-responses`, `save-branding`, `save-questions`, `save-office-use`).
   - `api/save-office-use.js` returned HTTP `200` on missing valid `submission_id` instead of `400`, and looked up UHID without scoping by `hospital_id`.
4. **Hardcoded Report/Print Fallbacks & `submit-feedback` Routing (`export.service.ts`, `printService.ts`, `App.tsx`):**
   - `export.service.ts` defaulted empty `departmentName` to `'Cardiology'`.
   - `printService.ts` defaulted missing incharge name to `'Dr. Ramesh Kumar / Quality Manager'`.
   - `App.tsx` posted `submit-feedback` only to `getApiUrl('submit-feedback.php')` instead of trying `/api/submit-feedback` directly first.
5. **Backend Live `todayResponses` Date Comparison & Empty Hospital Department Fallback (`api/get-responses.js`, `api/submit-feedback.js`):**
   - `api/get-responses.js` computed `todayCount` using `String(r.submittedAt || '').startsWith(todayStr)`, which always evaluated to `false` when `pg` returned `submitted_at` as a JavaScript `Date` object.
   - `api/submit-feedback.js` fell back to literal `departmentId = 1` if a hospital had zero rows in `department` and no department name was supplied, risking a foreign-key error on new hospitals.
6. **Repository Test Portability:**
   - Automated tests existed only in an external Antigravity scratch file rather than inside the repository (`tests/` + `npm test`).

---

## 3. Issues Already Resolved in Phase 2B (No Further Changes Required)

- **Deleted Static Datasets:** `frontend_source/src/app/real_db_data.ts` and `api/_lib/fallback_data.js` remained deleted with zero references across source files and built assets.
- **Dynamic Hospital Resolution & Active Status Guard:** `api/get-hospitals.js`, `api/_lib/request.js` (`resolveHospitalIdFromDb`), `api/login-ajax.js`, and `HospitalSelection.tsx` already enforced DB-backed active hospital lookup with zero hardcoded 3-hospital mappings.
- **Patient Lookup & Auth Enforcement:** `api/get-patient.js` and `App.tsx` (`handleUhidBlur`) already enforced portal/admin JWT checks, hospital isolation, exact UHID match (`LOWER(TRIM(uhid))`), `401`/`403` cleanup, and bilingual error prompts.
- **Dynamic Questions & Cold-Start Sync:** `api/get-questions.js`, `api/save-questions.js`, `App.tsx`, and `AdminDashboard.tsx` already loaded PostgreSQL questions dynamically with EN/TA labels, ordering, `feedback_form_id`, active/inactive sync, and zero fallback mock data on DB failure.
- **Safe API Error Responses & TypeScript Checking:** Safe HTTP `4xx`/`5xx` JSON error handling (`api/*.js`), `AdminDashboard` loading indicators (`isLoadingResponses`), clean `tsconfig.json` without `// @ts-nocheck` in `App.tsx`, and removal of unused invalid `patient-location-search.tsx` were all intact.

---

## 4. Files Modified / Added and Why

### Modified Files
- `api/get-responses.js` — Normalized `submittedAt` handling (`Date` instance, ISO string, or date string) so `summary.todayResponses` accurately counts today's live PostgreSQL records.
- `api/save-office-use.js` — Added `resolveHospitalIdFromDb` hospital scoping on UHID submission lookup (`AND fs.hospital_id = $2`) and returned HTTP `400` instead of `200` when a valid `submission_id` is missing.
- `api/submit-feedback.js` — Replaced hardcoded fallback `departmentId = 1` when a hospital has no departments with dynamic lookup/creation of a hospital-scoped `'General Care'` row in `department`.
- `frontend_source/src/app/App.tsx` — Removed global `'hms_layout_mode'` / `'hms_combine_pages'` `localStorage` fallbacks and updated feedback submission to try `/api/submit-feedback` before legacy PHP rewrite paths.
- `frontend_source/src/app/components/AdminDashboard.tsx` —
  - Fixed `deduplicateResponses` and `newSubs` reconciliation to deduplicate by `submission_id` (`id`) so repeat patient visits are preserved cleanly.
  - Scoped `officeUseByResponse`, `layoutMode`, and `combinePages` strictly per hospital (`hms_office_use_hospital_${hid}`, `hms_layout_mode_hospital_${hid}`, `hms_combine_pages_hospital_${hid}`).
  - Removed `hms_has_custom_branding_hospital_` blocking so DB `data.hospital` takes precedence.
  - Extracted shared `resolveOfficeUseRecord`, `isOfficeUseResolvedRecord`, and `persistOfficeUseRecord` helpers so detail and modal Office Use views update state and show success only after backend API confirmation and handle HTTP `401` session expiration cleanly across admin API requests.
- `frontend_source/src/services/export.service.ts` — Updated Excel and CSV exports to look up Office Use by `String(r.id)` before legacy UHID fallback, and replaced `'Cardiology'` empty-department default with `'General Care'`.
- `frontend_source/src/services/printService.ts` — Updated `printFeedbackReport` resolution counts and table rows to match `String(r.id)` / `r.officeUse` before UHID fallback, and replaced hardcoded `'Dr. Ramesh Kumar / Quality Manager'` fallback with `'—'`.
- `frontend_source/src/services/api.service.ts` — Removed hardcoded `'apollo-hospital'` fallback in `getEffectiveHospitalId()`.
- `package.json` — Added `"test": "node --experimental-test-module-mocks --test tests/hms.test.mjs"`.
- `frontend_source/dist/`, `frontend/`, `public/` — Updated compiled bundles (`index-C1OhZwVj.js`, `index-_1GAFhNX.css`, `index.html`) via `npm run build`.

### New Files
- `tests/hms.test.mjs` — Portable, repeatable automated test suite (`node:test`) inside the repository (`0` impact on Vercel `api/` serverless function count).
- `docs/PHASE_2C_IMPLEMENTATION_REPORT.md` — This report.

---

## 5. Database-Related Changes & Migration Requirements

- **No schema changes or SQL migrations were executed** in Phase 2C.
- **Prepared Schema Alignment (Already Prepared in Phase 2A — Not Yet Applied to Live DB):**
  - [database_migration_phase2a_ratings.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2a_ratings.sql) must be reviewed and run against target PostgreSQL databases to add `ratings.submission_id` (`BIGINT NULL`, FK -> `feedback_submission.submission_id`, index `idx_ratings_submission_id`). Until applied, `api/get-responses.js` safely detects column presence via `information_schema.columns`.
- **Optional Future Schema Enhancement Documented (No Code Blocker):**
  - In [database_schema.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_schema.sql#L222-L228), `public.referral` links to `patient_id` rather than `submission_id`. If independent referral tracking per repeat visit is required later, an additive nullable `submission_id BIGINT` migration on `referral` (similar to `ratings.submission_id`) can be added cleanly.

---

## 6. Security & Patient-Data Privacy Verification

- **Deleted Static PII Datasets:** Confirmed `frontend_source/src/app/real_db_data.ts` and `api/_lib/fallback_data.js` do not exist; source scan across `frontend_source/src` and `api` found **0 references** (`DELETED_DATASET_SRC_HITS: 0`).
- **Generated Asset PII & Source Map Scan:** Scanned all `3` built JS bundles (`frontend_source/dist/assets/index-C1OhZwVj.js`, `frontend/assets/index-C1OhZwVj.js`, `public/assets/index-C1OhZwVj.js`) and searched for `*.map`: **`PII_HITS: 0`**, **`SOURCEMAPS: 0`**.
- **Hardcoded Hospital / Question ID Scan:** Source scan for `apl-8092|cmc-4719|gov-3185|apollo-hospital|30,31,32|40,41,42` across `frontend_source/src` and `api` found **0** ID/code hits (the only `2` matches were UI placeholder hints `placeholder="e.g. Dr. Ramesh Kumar / Quality Manager"` in `AdminDashboard.tsx`).
- **Auth & Isolation:** All admin endpoints (`get-responses`, `save-questions`, `save-branding`, `save-office-use`) enforce `requireAdminAuth` and HTTP `401` session expiration handling on the client; `get-patient` requires valid `portal`/`admin` JWT and exact hospital match.

---

## 7. Hospital Data-Isolation Verification

- **Active Hospital Enforcement:** All endpoints resolve `hospital_id` via `resolveHospitalIdFromDb`, verifying active status in `hospital`.
- **Strict Per-Hospital Browser Storage:** Persisted questions, Yes/No questions, drafts, branding, departments, layout mode, combined-page mode, and Office Use (`CAPA`) caches all use hospital-scoped keys (`*_${hid}`), with unscoped global keys removed.
- **Repeat-Visit Isolation:** Feedback submissions and Office Use reviews key on `submission_id` (`r.id`) rather than collapsing by `uhid` across visits in `get-responses.js`, `AdminDashboard.tsx`, `export.service.ts`, and `printService.ts`.

---

## 8. Testing Results

| Check | Scope / Condition | Command | Pass / Fail / Blocked | Observed Output |
| :--- | :--- | :--- | :--- | :--- |
| Project-wide TypeScript | Real app `.ts`/`.tsx` files (`strict: false`) | `.\frontend_source\node_modules\.bin\tsc.cmd -p frontend_source/tsconfig.json --noEmit` | **PASS** | `TSC_EXIT: 0` (`0` errors) |
| Repository Automated Tests | **Mocked DB pool** (`tests/hms.test.mjs`) | `npm test` | **PASS** | `4` suites, `13` tests: **`13` passed, `0` failed, `0` skipped** (`515.98ms`) |
| API JS Syntax Check | All JS files under `api/` | `node --check` on `api/**/*.js` | **PASS** | **`13/13` files syntax OK** |
| Hardcoded IDs / Deleted Dataset Scan | `frontend_source/src` & `api` | PowerShell `Select-String` | **PASS** | **`0` deleted-dataset refs**; **`0` hardcoded hospital/question IDs** (`2` placeholder strings in `AdminDashboard.tsx` only) |
| Built Asset PII & Source Map Scan | `dist/assets`, `frontend/assets`, `public/assets` | PowerShell `Select-String` & `*.map` lookup | **PASS** | **`3` JS assets, `0` PII hits, `0` source maps** |
| Live PostgreSQL Integration | End-to-end live DB queries & UI flow | N/A (`HAS_ENV_DB: False`) | **BLOCKED** | `.env` and `DATABASE_URL` absent in local workspace |

---

## 9. Build & API Route-Count Results

- **Production Frontend Build:** `npm run build` (`vite build && node sync-dist.js`) — **PASS** (`1,936` modules built in `4.57s`; `dist/index.html` `6.29 kB`, `dist/assets/index-_1GAFhNX.css` `158.44 kB`, `dist/assets/index-C1OhZwVj.js` `739.10 kB`).
- **Build Synchronization Check:** SHA-256 hash comparison across `frontend_source/dist/`, `frontend/`, and `public/`:
  - `SYNC_HTML_MATCH: True`
  - `SYNC_JS_MATCH: True`
- **Vercel Top-Level API Route Count:** `Get-ChildItem -Path api -Filter *.js` = **`9` functions** (within Vercel Hobby plan limit of `<= 12`).

---

## 10. Remaining Limitations & Risks

1. **Live Database Integration Blocked Locally:** All backend unit tests ran against a mocked PostgreSQL pool because database credentials (`.env` / `DATABASE_URL`) are unavailable locally. Live staging smoke tests must verify actual PostgreSQL queries, sequences/defaults, and RLS behavior before production rollout.
2. **Legacy Non-TypeScript `tsconfig` Mode (`strict: false`):** Default `tsc --noEmit` passes (`0` errors); `App.tsx` passes `--strict` with `0` errors (`// @ts-nocheck` removed), while `8` strict-mode diagnostics remain in `AdminDashboard.tsx` (`6`) and `export.service.ts` (`2`) if `"strict": true` is enabled in a later cleanup phase.
3. **Unused Component / Doc Cleanup Deferred:** Phase 2E cleanup items (`components/ui/*`, `OfficeUseModal.tsx` consolidation vs inline modal, duplicate `frontend/` folder, `.php` URL compatibility aliases in `getApiUrl`) remain untouched to keep Phase 2C minimal and low-risk.

---

## 11. Confirmation

- **No SQL migrations** were executed against any database.
- **No `git commit`**, **`git push`**, or **Vercel deployment** was performed.
- Stopping after **Phase 2C** for your review before any further phases.
