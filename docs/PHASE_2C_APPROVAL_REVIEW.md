# HMS 2.4 — Phase 2C Final Independent Approval Review

**Review Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4` (Workspace: `C:\xampp\htdocs\HMS_V6.6\`)  
**Branch / Base Commit:** `main` @ `8fb1f09` (Backup branch: `backup/before-hms-corrections`)  
**Review Mode:** Strictly read-only independent review (no application code, tests, schema, or migration files modified; no SQL executed; no commits, pushes, or deployments; Phase 2D not started).

---

## Executive Decision: **HOLD — TARGETED CORRECTIONS REQUIRED**

The Phase 2C targeted correction pass fixed the repeat-visit `patient` overwrite, `DELETE FROM referral` wipe, `save-office-use.js` `404`/`403` validation, `AdminDashboard.tsx` dead `mockResponses`/static trend metrics, and restored/expanded `tests/hms.test.mjs` (`22/22` mocked tests pass alongside clean `tsc --noEmit`, `vite build`, and `9` API routes).

However, independent inspection of [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js), [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js), and [database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql) identified three specific blockers that require targeted correction before approving Phase 2D:

1. **New submissions can still be associated with inactive departments (`api/submit-feedback.js:154-164, 186-195`) — FAIL:**
   - When `targetDeptName` matches a deactivated department (`is_active = false`), or when `targetDeptName` is absent and `'General Care'` is deactivated (`is_active = false`), `submit-feedback.js` skips reactivation (good) but still assigns that **inactive** `department_id` to `feedback_submission`.
2. **Unscoped `body.department_id` bypasses hospital & active status checks (`api/submit-feedback.js:149-150`) — FAIL:**
   - If a numeric `body.department_id` is supplied directly in the payload, `submit-feedback.js` trusts it without verifying `hospital_id = $1` or `COALESCE(is_active, true) = true`, allowing cross-hospital or inactive department linkage.
3. **Unique active-department index lacks pre-creation duplicate handling (`database_migration_phase2c_visits_and_departments.sql:50-56`) — FAIL:**
   - `CREATE UNIQUE INDEX IF NOT EXISTS idx_department_hospital_active_name_unique` runs inside the single `BEGIN; ... COMMIT;` transaction with no pre-check or safe deduplication of any pre-existing duplicate active rows. If production already has duplicate active department names, index creation throws SQLSTATE `23505` and rolls back the entire Phase 2C migration.

---

## 1. Repeat-Visit Integrity Review

| Check Item | Status | File & Line Evidence | Detailed Findings |
|---|---|---|---|
| Same UHID retains independent visit dates and OP/IP details | **PASS** *(code + mocked)* / **NOT VERIFIED** *(live DB)* | `api/submit-feedback.js:237-249`; `api/get-responses.js:83-89, 235-246`; `api/get-patient.js:83-110` | `submit-feedback.js` writes per-visit `visit_type`, `op_no`, `op_date`, `ip_no`, `admission_date`, and `discharge_date` onto `feedback_submission` (when `feedback_submission.op_no` exists). `get-responses.js` uses `sub_*` fields exclusively whenever `hasPerSubVisitData` is true, and `get-patient.js` reads the latest `feedback_submission` (`ORDER BY submission_id DESC LIMIT 1`) for UHID autofill. |
| New submission never overwrites historical visit information | **PASS** *(code + mocked)* | `api/submit-feedback.js:209-234`; `api/get-responses.js:238` | `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE SET` updates permanent demographic fields (`first_name`, `age`, `gender`, `mobile`, `p_email`, `address`, `pin_code`, `city`, `state`, `country`, `hospital_id`) and **excludes** `op_no`, `op_date`, `ip_no`, `admission_date`, and `discharge_date`. On read, `get-responses.js:238` refuses `patient.*` visit fallback when `(subCountByPat[r.patient_id] || 0) > 1`. *(Note: `ON CONFLICT` still updates demographic/mobile fields and sets `hospital_id = EXCLUDED.hospital_id`, assuming `uq_patient_uhid` matches intended hospital/patient scope in production.)* |
| Referrals linked to the correct submission | **PASS** *(code + mocked)* / **NOT VERIFIED** *(live DB)* | `api/submit-feedback.js:389-405`; `api/get-responses.js:185-233` | `DELETE FROM referral WHERE patient_id = $1` was removed. When `referral.submission_id` exists (`hasRefSubId`), `submit-feedback.js` inserts `referral (submission_id, patient_id, referral_source, referral_other_text)`, and `get-responses.js` populates `referralBySub[submission_id]`. |
| Legacy `referral` (`submission_id IS NULL`) handled without mixing repeat visits | **PASS WITH MINOR EDGE CASE** *(code + mocked)* | `api/get-responses.js:201-233` | When a patient has at least one `submission_id`-scoped referral (`patHasScopedReferrals[patient_id] = true`), legacy `NULL`-`submission_id` referrals are excluded from contaminating newer visits. **Minor Edge Case (`api/get-responses.js:231-233`):** If a repeat patient has a pre-migration legacy referral (`submission_id IS NULL`) AND a post-migration second visit submitted with **empty** `why_choose_us`, `patHasScopedReferrals[patient_id]` stays falsy and the new visit still displays `legacyReferralByPat[patient_id]` (adding `&& (subCountByPat[r.patient_id] || 0) <= 1` when `hasRefSubId` is true would isolate that edge case symmetrically with visit dates). Same legacy-fallback caveat applies to `legacyRatingsByPat` at `lines 226-228` if a submission has zero ratings. |
| Existing patient information remains intact | **PASS** | `database_migration_phase2c_visits_and_departments.sql:9-13, 18-48`; `api/submit-feedback.js:209-234` | Migration only adds nullable columns/FK/indexes; no existing patient or historical feedback records are deleted or heuristically modified. |

---

## 2. General Care & Department Logic Review

| Check Item | Status | File & Line Evidence | Detailed Findings |
|---|---|---|---|
| Concurrent submissions cannot create duplicate active departments | **PASS** *(code)* / **NOT VERIFIED** *(live concurrency)* | `api/submit-feedback.js:151`; `database_migration_phase2c_visits_and_departments.sql:54-56` | Inside `BEGIN ... COMMIT`, `SELECT pg_advisory_xact_lock($1)` serializes department lookup/creation per `hospitalId` when `body.department_id` is omitted, backed by proposed partial unique index `idx_department_hospital_active_name_unique`. *(Note: admin writes in `api/save-questions.js:100-118` do not take the advisory lock, relying on the unique index once applied.)* |
| Existing inactive departments are not silently reactivated | **PASS** | `api/submit-feedback.js:153-204` | Neither `targetDeptName` resolution (`lines 154-171`) nor the default `'General Care'` fallback (`lines 186-203`) executes any `UPDATE department SET is_active = true`. |
| New submissions are not incorrectly associated with inactive departments | **FAIL** | `api/submit-feedback.js:154-164, 186-195` | 1. **Named department (`lines 154-164`):** `deptChk` lacks `AND COALESCE(is_active, true) = true`, so if an admin deactivated a department (e.g., `'Cardiology'` in `database_dump_with_data.sql:117`), matching submissions attach to that **inactive** `department_id`.<br>2. **General Care fallback (`lines 186-195`):** If `'General Care'` exists with `is_active = false` and no other active department exists for the hospital, `submit-feedback.js:194-195` assigns that **inactive** `'General Care'` `department_id` to `feedback_submission` (while `api/get-responses.js:55` filters departments with `COALESCE(is_active, true) = true`). |
| Existing duplicate active department records are handled safely before unique index creation | **FAIL** | `database_migration_phase2c_visits_and_departments.sql:50-56, 71-77` | `database_dump_with_data.sql:124-125` contains historical inactive duplicates (`Neurology` IDs `14` & `15`, `is_active = FALSE` in hospital 1), which do not conflict with `WHERE is_active = true`. However, **no pre-index cleanup/de-duplication runs before line 54** (`CREATE UNIQUE INDEX`). Any duplicate active `(hospital_id, LOWER(TRIM(department_name)))` rows already in live production will fail line 54 with `23505` and roll back the entire migration. |
| Hospital A's department cannot be used by Hospital B | **FAIL (Partial — `body.department_id` unvalidated)** | `api/submit-feedback.js:149-150` *(fail)* vs `158, 177, 189` *(pass)* | Name/fallback lookups filter strictly by `hospital_id = $1`/`$2`. However, when `body.department_id` is passed as a positive integer (`line 149`), `submit-feedback.js` does not verify `SELECT department_id FROM department WHERE department_id = $1 AND hospital_id = $2 AND COALESCE(is_active, true) = true`, allowing a payload for Hospital A to reference Hospital B's `department_id` (or an inactive `department_id`). |

### Exact Required Corrections for Section 2 & 3 Failures
1. **In `api/submit-feedback.js`:**
   - Validate explicit `body.department_id` against `WHERE department_id = $1 AND hospital_id = $2 AND COALESCE(is_active, true) = true` before trusting it; if invalid/inactive/foreign, clear `departmentId` and fall back to name/hospital lookup.
   - In `targetDeptName` lookup (`lines 154-162`), filter by `AND COALESCE(is_active, true) = true` so inactive departments are neither matched nor reactivated (`idx_department_hospital_active_name_unique` allows creating/keeping an active row separate from an `is_active = false` historical row, or reject deactivated department selections explicitly).
   - In `'General Care'` fallback (`lines 185-203`), because `idx_department_hospital_active_name_unique` is scoped `WHERE is_active = true`, determine the explicit domain rule cleanly:
     - **Option A (Recommended):** Never associate new submissions with an inactive department — query `WHERE hospital_id = $1 AND COALESCE(is_active, true) = true`, and if no active department exists, either create an active fallback (under a safe unconflicting name/partial index if `'General Care'` is deactivated) OR store `feedback_submission.department_id` nullable / system-default without reusing a deactivated `'General Care'` row; OR
     - **Option B (Explicit exception):** If an inactive `'General Care'` row is retained purely to avoid duplicate row creation (`database_schema.sql:41-48` has `department_id INTEGER NOT NULL` on `feedback_submission`), document whether attaching `feedback_submission` to an inactive `'General Care'` fallback is disallowed or intentional, **while still fixing `targetDeptName` and `body.department_id` validation**.
2. **In `database_migration_phase2c_visits_and_departments.sql`:**
   - Before `CREATE UNIQUE INDEX ... idx_department_hospital_active_name_unique` (`line 54`), safely deduplicate any pre-existing active duplicates (or run a `DO $$` / `UPDATE` deactivation step keeping the lowest `department_id` active for each `(hospital_id, LOWER(TRIM(department_name)))` and normalizing any `is_active IS NULL` to `true`, or split index creation from schema column additions so active-duplicate cleanup cannot roll back the `feedback_submission`/`referral` columns). Also align index predicate `WHERE COALESCE(is_active, true) = true` vs `WHERE is_active = true` (`NOT NULL` / `COALESCE` consistency with application queries).

---

## 3. SQL Migration Review (`database_migration_phase2c_visits_and_departments.sql`)

| Check Item | Status | File & Line Evidence | Detailed Findings |
|---|---|---|---|
| Column types match referenced tables | **PASS** | `database_migration_phase2c_visits_and_departments.sql:19-29`; `database_schema.sql:110, 183-187, 230` | `visit_type VARCHAR(10)`, `op_no VARCHAR(50)`, `op_date DATE`, `ip_no VARCHAR(50)`, `admission_date DATE`, `discharge_date DATE` match `patient` types (`database_schema.sql:183-187`). `referral.submission_id BIGINT` matches `feedback_submission.submission_id BIGINT` (`database_schema.sql:110`). |
| Foreign keys reference correct columns | **PASS** | `database_migration_phase2c_visits_and_departments.sql:31-45`; `database_schema.sql:125` | `fk_referral_submission` references `public.feedback_submission (submission_id) ON DELETE SET NULL ON UPDATE CASCADE`, guarded idempotently against `pg_constraint`. |
| Index creation is safe for existing data | **FAIL** *(department unique index)* / **PASS** *(referral index)* | `database_migration_phase2c_visits_and_departments.sql:47-56` | `idx_referral_submission_id` (`lines 47-48`) is safe for existing data. `idx_department_hospital_active_name_unique` (`lines 54-56`) is **unsafe if pre-existing active duplicate department rows exist in live DB** (no deduplication step precedes it; partial predicate `WHERE is_active = true` also differs slightly from application queries' `COALESCE(is_active, true) = true`). |
| Existing records preserved; no destructive operations / no guessed backfill | **PASS** | `database_migration_phase2c_visits_and_departments.sql:16-58` | No `DELETE`, `DROP`, `TRUNCATE`, or heuristic `UPDATE` backfilling occurs; legacy NULL rows are preserved and diagnostic queries are read-only (`lines 60-78`). |
| Safe to run in a controlled maintenance window | **FAIL (Conditional on deduplication fix)** | `database_migration_phase2c_visits_and_departments.sql:16-58` | Because lines 16–58 execute in a single transaction, an active-department duplicate during `CREATE UNIQUE INDEX` rolls back the `feedback_submission` and `referral` alterations too. Separating or deduplicating active department duplicates beforehand is required for guaranteed maintenance-window safety. |

---

## 4. Test Suite Review (`tests/hms.test.mjs`)

Inspected all `1,111` lines of [tests/hms.test.mjs](file:///c:/xampp/htdocs/HMS_V6.6/tests/hms.test.mjs) (`22` tests across `6` suites).

- **All 8 Restored Phase 2B Scenarios:** **PASS (Mocked DB / Source Checks)**
  1. `get-responses.js` pre-migration `ratings.submission_id = false` fallback (`lines 635-670`).
  2. `get-responses.js` `200 []` empty DB vs `500` DB outage & `get-hospitals.js` `500` (`lines 672-703`).
  3. `submit-feedback.js` missing `op_date` / omitted `why_choose_us` + dynamic `feedback_form_id` lookup (`lines 388-423`).
  4. `get-questions.js` cold-start EN/TA labels, `ratingMode: 'star'`, `cardColor`, `describeIssueTrigger`, empty arrays, `500` (`lines 705-781`).
  5. `get-patient.js` parameterized `LOWER(TRIM(uhid))` slug lookup (`kauvery`), no wildcards/`hospital_id = 0` (`lines 785-842`).
  6. Inactive/nonexistent numeric & slug hospital `400` sweep across all 6 data endpoints (`lines 844-871`).
  7. `save-office-use.js` `GET` `405` rejection (`lines 890-893`).
  8. `App.tsx` `401`/`403` handler & `AdminDashboard.tsx` `isLoadingResponses ?` checks (`lines 1083-1110`, static file assertions).
- **Repeat Submissions & Referral Isolation:** **PASS (Mocked DB)** — `lines 321-386` (verifies `ON CONFLICT` SQL excludes visit fields, writes `feedback_submission` visit fields, performs 0 `DELETE FROM referral`, inserts `referral.submission_id`) and `lines 493-633` (verifies `get-responses.js` keeps repeat visits `201` & `202` separate for `UH10` across dates, ratings, referrals, and CAPA status).
- **General Care Concurrency:** **PARTIAL / MOCKED ONLY** (`lines 425-467`) — Asserts `pg_advisory_xact_lock` SQL call with `[1]` and single `INSERT INTO department`, **but does not exercise true concurrent DB transactions or PostgreSQL lock blocking** (mock `pg` pool only).
- **Inactive Department Behavior:** **PASS FOR CURRENT CODE (EXPOSES DESIGN CONFLICT)** (`lines 425-449`) — Explicitly mocks 0 active departments + inactive `'general care'` id `55` and asserts `sub1.params[2] === 55`, confirming by test that submissions currently link to inactive `department_id = 55`.
- **Office Use `404`/`403`/`405`:** **PASS (Mocked DB)** (`lines 890-947`) — Verifies `405`, `400`, `404` (both Hospital Admin & Super Admin), `403` cross-hospital block, and `200`.
- **Export & Print Isolation:** **PASS (Runtime TS-Stripped Unit Test with DOM Mock)** (`lines 951-1081`) — Executes real `export.service.ts` and `printService.ts` logic via Node `stripTypeScriptTypes` on repeat visits `201` (`Reviewed`) and `202` (`Pending`) for `UH10`. *(Browser DOM printing / Excel download behavior and React `AdminDashboard.tsx` rendering remain mocked/static rather than E2E browser-tested.)*
- **Distinction — Mocked Tests vs Live PostgreSQL Integration Tests:**
  - **Mocked Tests (`22/22` pass):** All tests intercept `api/_lib/db.js` via `mock.module`. They prove SQL parameterization, conditional branches, HTTP status codes, and JS formatting logic under simulated return rows.
  - **Live PostgreSQL Integration Tests (`NOT VERIFIED`):** `.env` and `DATABASE_URL` are absent locally. Real PostgreSQL schema compatibility (`uq_patient_uhid`, `pg_advisory_xact_lock` contention, `fk_referral_submission`, `idx_department_hospital_active_name_unique`, `NOT NULL` PK sequences/defaults on `feedback_submission`/`patient`/`department`/`referral`, and `ORDER BY` behavior) has **not** been tested against a live database.

---

## 5. Final Verification Run Results (Executed Read-Only During Review)

| Verification Check | Exact Command | Outcome | Exact Output |
|---|---|---|---|
| TypeScript check | `& ".\frontend_source\node_modules\.bin\tsc.cmd" -p frontend_source/tsconfig.json --noEmit` | **PASS** | `TSC_EXIT:0` (`0` errors) |
| Repository test suite (mocked DB) | `npm test` (`tests/hms.test.mjs`) | **PASS** | `22` tests across `6` suites: `22` passed, `0` failed, `0` skipped (`575.39ms`) |
| API syntax checks | `node --check` on all `api/**/*.js` | **PASS** | `SYNTAX_OK:13` (`0` syntax errors) |
| Top-level Vercel API route count | Count of `api/*.js` files | **PASS** | `TOP_LEVEL_API_COUNT:9` (`<= 12` Hobby limit) |
| Frontend production build | `npm run build` (`vite build && node sync-dist.js`) | **PASS** | `BUILD_EXIT:0`; `1936` modules (`4.12s`); synced `index-CQKa8R62.js` (`740.93 kB`) & `index-C25XGJ69.css` (`158.53 kB`) to `frontend/` and `public/` |
| Live PostgreSQL & Browser E2E | N/A | **NOT VERIFIED** | Blocked locally (no `.env` / `DATABASE_URL`) |

---

## 6. Summary Matrix & Recommendation

| Review Area | Status | Notes |
|---|---|---|
| 1. Repeat-visit integrity (`submit-feedback`, `get-responses`, `get-patient`, referrals) | **PASS** *(code + mocked; minor zero-referral legacy edge case noted)* / **NOT VERIFIED** *(live DB)* | `patient` visit fields no longer overwritten; `feedback_submission` & `referral` store per-submission records cleanly. |
| 2. General Care & department logic | **FAIL** | New submissions associate with inactive `targetDeptName` / inactive `'General Care'`; `body.department_id` skips `hospital_id`/`is_active` ownership validation; pre-existing active duplicate handling missing before unique index. |
| 3. SQL migration (`database_migration_phase2c_visits_and_departments.sql`) | **FAIL** *(active duplicate index safety)* | Column types, FK, non-destructive preservation pass; unique index creation needs pre-index active duplicate guard/dedup before maintenance-window execution. |
| 4. Test suite (`tests/hms.test.mjs`) | **PASS (Mocked)** / **NOT VERIFIED (Live PostgreSQL)** | `22/22` reproducible mocked tests covering all 8 restored Phase 2B scenarios plus repeat visits, exports/print, and CAPA `404`/`403`. |
| 5. Build, TS, Syntax & Vercel route count | **PASS** | `tsc` exit `0`, `node --check` `13/13`, `9` top-level routes, Vite build `0`. |

**Final Recommendation:** **`HOLD — TARGETED CORRECTIONS REQUIRED`**  
Fix the 3 targeted blockers (inactive-department association + `body.department_id` hospital validation in `api/submit-feedback.js`, and safe pre-index active-department deduplication/separation in `database_migration_phase2c_visits_and_departments.sql`) before approving for Phase 2D or applying the migration in staging.
