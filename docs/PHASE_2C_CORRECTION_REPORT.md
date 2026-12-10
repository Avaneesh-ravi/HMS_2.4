# HMS 2.4 — Phase 2C Targeted Correction Report

**Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4`  
**Branch / Base Commit:** `main` @ `8fb1f09` (Backup branch: `backup/before-hms-corrections`)  
**Workspace:** `C:\xampp\htdocs\HMS_V6.6\`  
**Phase Scope:** Targeted corrections for all FAIL findings in `docs/PHASE_2C_FINAL_VERIFICATION_REPORT.md` (Phase 2D NOT started)

---

## 1. Executive Summary & Confirmation

All FAIL findings from the Phase 2C independent verification (`docs/PHASE_2C_FINAL_VERIFICATION_REPORT.md`) have been resolved and verified locally with TypeScript type checking, Node syntax checks, mocked repository tests, production Vite bundling/sync, and static PII/hardcoded-data scans.

- **Database Migration Execution:** **NO SQL migrations were executed** against any database.
- **Production Database Records:** **NO database records were altered or deleted.**
- **Git / Deployment Status:** **NO `git commit`, `git push`, or deployment occurred.**
- **Live PostgreSQL Verification:** **NOT VERIFIED** locally (`.env` absent; `DATABASE_URL` environment variable not set).

---

## 2. Original FAIL Findings, Root Causes & Corrections

### Finding 1 (Critical): Repeat-Visit `patient` Metadata & `referral` Overwrite
- **Original FAIL Reference:** `docs/PHASE_2C_FINAL_VERIFICATION_REPORT.md` Section 1A (`api/submit-feedback.js:163-185, 341-351`; `api/get-responses.js:63-69, 165-184`).
- **Root Cause:**
  1. `patient` held visit-specific columns (`op_no`, `op_date`, `ip_no`, `admission_date`, `discharge_date`), and `api/submit-feedback.js` executed `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE SET ...`, overwriting visit columns whenever an existing UHID submitted a second feedback entry.
  2. `api/submit-feedback.js` executed `DELETE FROM referral WHERE patient_id = $1` before inserting the new visit's `referral` row (`why_choose_us`), erasing prior visits' referral sources and causing `api/get-responses.js` to attach Visit #2's visit dates and referral text to Visit #1.
- **Files Modified:**
  - `api/submit-feedback.js`
  - `api/get-responses.js`
  - `api/get-patient.js`
  - `database_schema.sql`
  - `database_migration_phase2c_visits_and_departments.sql` *(new unexecuted migration)*
- **Exact Corrections Made:**
  1. **`api/submit-feedback.js`:**
     - Queries `information_schema.columns` once per request for `ratings.submission_id` (`has_ratings_sub_id`), `feedback_submission.op_no` (`has_sub_visit_cols`), and `referral.submission_id` (`has_ref_sub_id`).
     - Stopped overwriting `patient.op_no`, `patient.op_date`, `patient.ip_no`, `patient.admission_date`, and `patient.discharge_date` inside `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE SET` — only permanent demographic fields (`first_name`, `last_name`, `age`, `gender`, `mobile_no`, `address`, `street`, `city_village`, `district`, `state`) and `patient_type` are updated on conflict.
     - Persists per-visit `visit_type`, `op_no`, `op_date`, `ip_no`, `admission_date`, and `discharge_date` directly on `feedback_submission` when `hasSubVisitCols` is present (and preserves legacy insert signature if pre-migration).
     - Removed `DELETE FROM referral WHERE patient_id = $1`. Inserts each submission's `referral` record scoped with `submission_id` when `hasRefSubId` is true (or `patient_id` only when pre-migration).
  2. **`api/get-responses.js`:**
     - Reads `sub_visit_type`, `sub_op_no`, `sub_op_date`, `sub_ip_no`, `sub_admission_date`, and `sub_discharge_date` from `feedback_submission` when `hasSubVisitCols` is true. For legacy rows (`submission` visit columns all `NULL`), falls back to `patient.*` only when safe so multi-visit records with populated visit snapshots never inherit another visit's dates.
     - Queries `referral` rows with `submission_id` (`referralBySub`) when `hasRefSubId` is true; tracks `patHasScopedReferrals` per patient so legacy `submission_id IS NULL` referrals never overwrite or bleed into newer scoped submissions.
     - Similarly isolates legacy `ratings` (`submission_id IS NULL`) per `patient_id` only when the response has no `submission_id`-scoped ratings and `hasRatingsSubmissionId` fallback applies safely.
  3. **`api/get-patient.js`:**
     - Checks `feedback_submission.op_no` existence and fetches the latest `feedback_submission` visit fields (`ORDER BY submission_id DESC LIMIT 1`) merged onto the `patient` response when available, so UHID autofill reflects the patient's most recent visit without mutating `patient` table history.

---

### Finding 2 (Critical): `'General Care'` Department Duplication & Concurrency Race
- **Original FAIL Reference:** `docs/PHASE_2C_FINAL_VERIFICATION_REPORT.md` Section 1C (`api/submit-feedback.js:131-159`; `database_schema.sql:41-48`).
- **Root Cause:**
  1. `submit-feedback.js` only checked `WHERE is_active = true` when searching for `'General Care'` (or fallback departments), meaning a deactivated `'General Care'` row caused a duplicate `'General Care'` row insert instead of safe reuse.
  2. `department` lacked a uniqueness guard or lock, allowing two concurrent feedback submissions for a hospital without active departments to both see `0` rows and both insert `'General Care'` (or duplicate named departments).
- **Files Modified:**
  - `api/submit-feedback.js`
  - `database_migration_phase2c_visits_and_departments.sql` *(new unexecuted migration)*
- **Exact Corrections Made:**
  1. Acquires `SELECT pg_advisory_xact_lock($1)` keyed by `hospitalId` inside the database transaction prior to department resolution, serializing concurrent department lookups/inserts for the same hospital without blocking other hospitals.
  2. Matches named departments strictly on `hospital_id = $2` (`LOWER(TRIM(department_name)) = LOWER(TRIM($1))`) without silently reactivating inactive rows or falling back across `hospital_id = 0`.
  3. When falling back cleanly (no explicit active target matched), looks for active non-`'General Care'` departments first, then any existing `'General Care'` row regardless of `is_active` (preserving manually deactivated status without inserting a second row), and only inserts `'General Care'` if no `'General Care'` row exists at all under the transaction advisory lock.
  4. Added partial unique index `idx_department_hospital_active_name_unique` in `database_migration_phase2c_visits_and_departments.sql` (scoped `WHERE is_active = true` so historical inactive duplicate rows such as legacy entries observed in `database_dump_with_data.sql` do not break migration application).

---

### Finding 3: `api/save-office-use.js` Non-Existent `submission_id` & Ownership Check
- **Original FAIL Reference:** `docs/PHASE_2C_FINAL_VERIFICATION_REPORT.md` Section 1B (`api/save-office-use.js:69-76`).
- **Root Cause:** Ownership lookup `SELECT hospital_id FROM feedback_submission WHERE submission_id = $1` previously skipped non-existent rows (`ownerRes.rows.length === 0`) for non-SuperAdmins and allowed SuperAdmins to execute an update against a missing `submission_id` without returning HTTP `404`.
- **Files Modified:**
  - `api/save-office-use.js`
- **Exact Corrections Made:**
  - Executes `SELECT hospital_id FROM feedback_submission WHERE submission_id = $1 LIMIT 1` for **all** authenticated roles.
  - Returns HTTP `404` (`{ success: false, message: 'Feedback submission not found.' }`) when `ownerRes.rows.length === 0`.
  - Returns HTTP `403` (`{ success: false, message: 'Forbidden: cross-hospital modification rejected.' }`) when `Number(ownerRes.rows[0].hospital_id) !== hospitalId`.
  - Uses `RETURNING submission_id` on `UPDATE feedback_submission` and verifies `updateRes.rowCount > 0` before returning HTTP `200`.

---

### Finding 4: Test Coverage Regression (`13` tests vs Phase 2B `21` tests)
- **Original FAIL Reference:** `docs/PHASE_2C_FINAL_VERIFICATION_REPORT.md` Section 2.
- **Root Cause:** Transitioning from the temporary scratch test suite (`21` tests) to `tests/hms.test.mjs` (`13` tests) omitted `8` scenarios and covered `export.service.ts` / `printService.ts` only via source-string checks.
- **Files Modified:**
  - `tests/hms.test.mjs`
- **Exact Corrections Made:**
  Restored all `8` omitted scenarios and added runtime multi-visit / concurrency / CAPA `404`/`403` / export & print regression tests inside `tests/hms.test.mjs` (reproducible via `npm test`):
  1. Restored pre-migration `ratings.submission_id = false` fallback in `get-responses.js`.
  2. Restored `get-responses.js` HTTP `200 []` empty state vs HTTP `500` DB outage distinction (and `get-hospitals.js` `500`).
  3. Restored `submit-feedback.js` missing optional `op_date` and omitted `why_choose_us` edge case + dynamic `feedback_form_id` resolution.
  4. Restored `get-questions.js` cold-start DB retrieval preserving English/Tamil labels, `ratingMode: 'star'`, `cardColor`, `describeIssueTrigger`, ordering, empty `[]`, and `500` DB error handling.
  5. Restored `get-patient.js` valid `200` parameterized `LOWER(TRIM(uhid))` query check via active DB slug (`kauvery`) without wildcards/`hospital_id = 0`.
  6. Restored inactive & nonexistent numeric/slug hospital `400` sweep across all 6 data endpoints (`get-questions`, `submit-feedback`, `get-responses`, `save-questions`, `save-branding`, `get-patient`).
  7. Restored `save-office-use.js` `GET` `405` rejection (alongside `400` missing ID, `404` non-existent submission, and `403` cross-hospital check).
  8. Restored `App.tsx` `handleUhidBlur` `401`/`403` handling & `AdminDashboard.tsx` `isLoadingResponses` UI loading checks.
  9. **New Multi-Visit & Concurrency Tests Added:**
     - Same UHID repeat-visit `submit-feedback` + `get-responses` isolation (separate OP/IP visit dates, ratings, referrals, and Office Use/CAPA records).
     - `submit-feedback` `pg_advisory_xact_lock` execution and reuse of inactive `'General Care'` without silent reactivation or duplicate insertion.
     - Runtime execution of `frontend_source/src/services/export.service.ts` (`generateFeedbackReportCSV` / Excel HTML builder helpers via Node `stripTypeScriptTypes`) and `frontend_source/src/services/printService.ts` (`printFeedbackReport`) verifying repeat visits emit distinct rows and independent CAPA statuses.

---

### Finding 5: Unused `mockResponses` & Static Overview Trend Labels in `AdminDashboard.tsx`
- **Original FAIL Reference:** `docs/PHASE_2C_FINAL_VERIFICATION_REPORT.md` Executive Decision #4 & Section 1F (`AdminDashboard.tsx:655-781, 2312, 2326, 2370`).
- **Root Cause:** `mockResponses` (3 fake patients) was left dead in source; Overview KPI cards displayed static hardcoded trend text (`↑ 8% this month`, `↑ 2% this week`, `↑ 12% vs yesterday`) and a hardcoded 4.5-star clip percentage on Average Rating regardless of actual data.
- **Files Modified:**
  - `frontend_source/src/app/components/AdminDashboard.tsx`
- **Exact Corrections Made:**
  1. Deleted the unused `mockResponses` array (`Rajesh Kumar`, `Priya Menon`, `Mohammed Ali`).
  2. Computed Overview KPI trend subtitles directly from `responses`:
     - Total Responses: current month vs previous month count (`monthTrend`, or neutral empty/baseline message when zero records exist).
     - Recommend Rate: current 7-day window vs prior 7-day window difference (`recommendTrend`, or neutral summary when unavailable).
     - Average Rating: dynamically fills 5 stars proportional to actual `averageRating` (and renders unhighlighted when zero ratings exist) instead of a fixed clip percentage.
     - Today's Responses: today vs yesterday comparison (`todayTrend`, showing live delta or baseline note when zero).

---

## 3. Proposed SQL Migration & Historical Data Documentation

### Migration File Prepared (NOT Executed)
- **File:** `database_migration_phase2c_visits_and_departments.sql` (schema defaults also mirrored in `database_schema.sql`).
- **Why It Is Needed:**
  1. Adds nullable visit snapshot columns (`visit_type`, `op_no`, `op_date`, `ip_no`, `admission_date`, `discharge_date`) to `public.feedback_submission` so repeat visits by the same UHID retain distinct visit numbers and OP/IP dates without overwriting `patient` records.
  2. Adds nullable `submission_id BIGINT` (`fk_referral_submission`, `idx_referral_submission_id`) to `public.referral` so each submission keeps its own referral source (`why_choose_us`) independently.
  3. Adds partial unique index `idx_department_hospital_active_name_unique` on `public.department (hospital_id, LOWER(TRIM(department_name))) WHERE is_active = true` to guarantee database-level uniqueness alongside `pg_advisory_xact_lock`.
- **Unresolved Historical Records:**
  - Pre-existing `feedback_submission` rows with `NULL` visit columns and pre-existing `referral` rows with `NULL` `submission_id` are **preserved without guessed backfilling** when a `patient_id` has multiple historical submissions. Read-only diagnostic SQL queries are included at the bottom of `database_migration_phase2c_visits_and_departments.sql` for operator inspection prior to deployment.

---

## 4. Verification Results (Latest Post-Edit Run)

| Verification Check | Command / Scope | Outcome | Exact Output / Count |
|---|---|---|---|
| TypeScript Check | `& ".\frontend_source\node_modules\.bin\tsc.cmd" -p frontend_source/tsconfig.json --noEmit` | **PASS** | `TSC_EXIT:0` (`0` errors) |
| Repository Test Suite (Mocked DB) | `npm test` (`tests/hms.test.mjs`) | **PASS** | `22/22` passed, `0` failed, `0` skipped (`6` suites, `596.64ms`) |
| API JS Syntax & Route Count | `node --check` on `api/**/*.js` + top-level `api/*.js` count | **PASS** | `SYNTAX_OK:13`; `TOP_LEVEL_API_COUNT:9` (`<= 12` Vercel Hobby limit) |
| Frontend Production Build & Sync | `npm run build` (`vite build && node sync-dist.js`) | **PASS** | `BUILD_EXIT:0`; `1936` modules built (`4.02s`); synced `index-CQKa8R62.js` (`740.93 kB`) & `index-C25XGJ69.css` (`158.53 kB`) to `frontend/` and `public/` |
| Static Hardcoded & Bundle PII Scan | Scanned `frontend_source/src`, `api/`, `frontend_source/dist/assets`, `frontend/assets`, `public/assets` | **PASS** | `ASSET_JS_FILES:3; PII_HITS:0; SOURCEMAPS:0; SRC_HITS:0` |
| Live PostgreSQL & Browser E2E | `.env` / `DATABASE_URL` availability | **NOT VERIFIED** | `HAS_ENV_DB:False; ENV_DATABASE_URL:False` (blocked locally by absent DB credentials) |

### Test Suite Comparison vs Phase 2B
- **Phase 2B Scratch Suite:** `21` tests (`7` suites).
- **Initial Phase 2C Suite (Prior Report):** `13` tests (`4` suites) — `8` scenarios dropped.
- **Final Phase 2C Corrected Suite (`tests/hms.test.mjs`):** **`22` tests across `6` suites** (`22` passed, `0` failed, `0` skipped). Every Phase 2B scenario was restored alongside new repeat-visit, advisory-lock department, `save-office-use` `404`/`403`, and runtime export/print tests (with minor consolidation in suite organization accounting for `22` discrete `it(...)` cases covering all original checks plus new multi-visit assertions).

---

## 5. Remaining Risks & Pre-Deployment Steps

1. **Live PostgreSQL Integration (`NOT VERIFIED`):** Mocked `pg` tests validate SQL parameters, branching logic, and API status codes, not live database constraints or latency. Run `database_migration_phase2a_ratings.sql` and `database_migration_phase2c_visits_and_departments.sql` in staging first after taking a snapshot backup.
2. **Legacy Multi-Visit Data Granularity:** Historical submissions created prior to applying `database_migration_phase2c_visits_and_departments.sql` still lack `feedback_submission` OP/IP snapshots and `referral.submission_id`; `get-responses.js` preserves them safely without guessing cross-visit links.
3. **Database Unique Constraint Scope (`uq_patient_uhid`):** Confirm on production PostgreSQL whether `uq_patient_uhid` is composite `(hospital_id, uhid)` or global `(uhid)` using read-only catalog inspection before live multi-hospital rollout.

---

**Phase Gate:** Phase 2C Targeted Correction Pass is complete. Ready for human review prior to committing, applying SQL migrations in staging, or starting Phase 2D.
