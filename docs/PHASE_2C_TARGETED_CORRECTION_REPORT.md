# HMS 2.4 — Phase 2C Targeted Correction Pass Report

**Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4`  
**Branch / Base Commit:** `main` @ `8fb1f09` (Backup branch: `backup/before-hms-corrections`)  
**Workspace:** `C:\xampp\htdocs\HMS_V6.6\`  
**Reference Review:** `docs/PHASE_2C_APPROVAL_REVIEW.md`  
**Phase Scope:** Targeted corrections for confirmed Phase 2C findings only (Phase 2D not started)

---

## 1. Executive Summary & Safeguard Confirmations

All blockers identified in [PHASE_2C_APPROVAL_REVIEW.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2C_APPROVAL_REVIEW.md) have been corrected and verified with automated tests (`25/25` passed across `6` suites), TypeScript checking (`0` errors), API JS syntax checks (`13/13`), Vercel API route count (`9 <= 12`), production Vite build/sync (`0`), and static/bundle PII scans (`0` hits).

- **SQL Migrations Executed:** None (no SQL statements executed against any live or local database).
- **Database Records Altered / Deleted:** None.
- **Git / Deployment Status:** No `git commit`, `git push`, or Vercel deployment occurred.
- **Live PostgreSQL & Browser Verification:** **NOT VERIFIED** locally (`.env` absent; `DATABASE_URL` not set).

---

## 2. Findings & Exact Corrections

### Finding 1 — Department Validation & Active Status Enforcement ([api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L148-L259))
- **Review Finding:**
  1. Explicit `body.department_id` skipped existence, `hospital_id` ownership, and `is_active` checks.
  2. Named department lookup (`targetDeptName`) could select an inactive (`is_active = false`) department row.
  3. Default `'General Care'` fallback could link new submissions to an inactive `'General Care'` department when zero active departments existed for a hospital.
- **Changed File & Line References:** `api/submit-feedback.js:148-259`
- **Exact Corrections Applied:**
  1. **Strict explicit `body.department_id` validation (`lines 149-192`):**
     - Validates positive 32-bit integer format (`/^[1-9]\d*$/` and `<= 2147483647`); invalid formats roll back and return HTTP `400` (`Invalid department identifier.`).
     - Queries `SELECT department_id, hospital_id, COALESCE(is_active, true) AS is_active FROM department WHERE department_id = $1 LIMIT 1`.
     - Missing row -> rolls back and returns HTTP `400` (`Selected department does not exist.`).
     - Cross-hospital `hospital_id` mismatch -> rolls back and returns HTTP `403` (`Selected department does not belong to this hospital.`).
     - Inactive department (`is_active === false`) -> rolls back and returns HTTP `400` (`Selected department is inactive.`).
     - Never substitutes a fallback department when an explicit `body.department_id` fails validation.
  2. **Active-only named department resolution (`lines 194-222`):**
     - Acquires `SELECT pg_advisory_xact_lock($1)` for `hospitalId`.
     - Queries matching `(TRIM(LOWER(department_name)) = TRIM(LOWER($1)) OR department_code = $1) AND hospital_id = $2` ordered by `COALESCE(is_active, true) DESC, department_id ASC LIMIT 1`.
     - If matched and `is_active === false`, does **not** reactivate or link; rolls back and returns HTTP `400` (`Selected department is inactive.`).
     - If no match exists at all, inserts a new active department (`is_active = true`) under the advisory lock cleanly.
  3. **Safe `'General Care'` fallback without linking to inactive rows (`lines 224-258`):**
     - Queries active departments (`WHERE hospital_id = $1 AND COALESCE(is_active, true) = true ORDER BY department_id ASC LIMIT 1`).
     - If `0` active departments exist, checks `WHERE hospital_id = $1 AND TRIM(LOWER(department_name)) = 'general care'`. If an inactive `'General Care'` row exists (`existingGeneral.rows.length > 0`), it is **neither reactivated nor assigned**; the transaction rolls back and returns HTTP `400` (`No active General Care department is available for this hospital.`).
     - Only if no active departments and no existing `'General Care'` row exist does it create `'General Care'` (`is_active = true`) once under `pg_advisory_xact_lock($1)`.

### Finding 2 — SQL Migration Duplicate-Active Preflight Check ([database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql#L50-L113))
- **Review Finding:** `CREATE UNIQUE INDEX IF NOT EXISTS idx_department_hospital_active_name_unique` ran inside `BEGIN; ... COMMIT;` without checking for pre-existing duplicate active rows, and used `WHERE is_active = true` rather than `WHERE COALESCE(is_active, true) = true`.
- **Changed File & Line References:** `database_migration_phase2c_visits_and_departments.sql:50-113`
- **Preflight Behavior & Corrections Applied:**
  1. Added a PL/pgSQL `DO $$ ... END $$;` preflight block (`lines 56-86`) inside the existing `BEGIN; ... COMMIT;` transaction **before** `CREATE UNIQUE INDEX` (`lines 88-90`).
  2. Preflight groups `public.department` by exact expression `(hospital_id, LOWER(TRIM(department_name)))` with `WHERE COALESCE(is_active, true) = true` (`HAVING COUNT(*) > 1`).
  3. If any duplicates exist, raises a descriptive `EXCEPTION` listing every offending `hospital_id`, normalized department name, count, and conflicting `department_id` values (`STRING_AGG`), safely aborting and rolling back the entire transaction without automatically deleting, merging, renaming, or deactivating any department rows.
  4. Updated `idx_department_hospital_active_name_unique` (`lines 88-90`) and diagnostic query #2 (`lines 105-112`) to use `WHERE COALESCE(is_active, true) = true` so index semantics match all application department lookups identically and remain idempotent (`IF NOT EXISTS`).

### Finding 3 — Legacy Referral Isolation for Multi-Visit Zero-Referral Submissions ([api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js#L232-L241))
- **Review Finding:** Around `api/get-responses.js:231-233`, if a repeat patient had a pre-migration legacy `referral` row (`submission_id IS NULL`) and submitted a newer visit with zero referrals (`why_choose_us = []`), `patHasScopedReferrals[patient_id]` stayed falsy and the newer visit could inherit the older visit's unresolved legacy referral.
- **Changed File & Line References:** `api/get-responses.js:232-241`
- **Exact Corrections Applied:**
  - Introduced `allowLegacyReferralFallback` requiring **all three** conditions before reading `legacyReferralByPat[r.patient_id]`:
    1. `!patHasScopedReferrals[r.patient_id]` (patient has no submission-scoped referrals),
    2. `!hasPerSubVisitData` (current submission has no post-migration per-visit snapshot fields), and
    3. `(!hasRefSubId || (subCountByPat[r.patient_id] || 0) <= 1)` (either pre-migration schema without `referral.submission_id`, or single-submission patient).
  - Historical data remains completely untouched with zero guessed backfills: single-visit legacy patients preserve their referral records, while multi-visit or post-migration zero-referral submissions never inherit `NULL`-`submission_id` referrals.

---

## 3. Extended Tests & Results ([tests/hms.test.mjs](file:///c:/xampp/htdocs/HMS_V6.6/tests/hms.test.mjs))

Retained all existing Phase 2B and Phase 2C tests and added/updated regression tests in `tests/hms.test.mjs:425-621` and `tests/hms.test.mjs:789-833` covering all 8 required scenarios:

1. **Active department selection:** Explicit active `body.department_id` (`14`) on Hospital 1 -> HTTP `200`, submission linked to `department_id = 14`.
2. **Inactive department rejection:** Both explicit inactive `body.department_id` (`15`) and inactive `department_name` (`'Old Ortho'`) -> HTTP `400`, transaction rolled back, zero `UPDATE department`, zero `INSERT INTO department`, zero `feedback_submission` insert.
3. **Cross-hospital department ID rejection:** Hospital 2 `department_id` (`25`) sent to Hospital 1 -> HTTP `403`, zero fallback substitution.
4. **Nonexistent / malformed department ID rejection:** Missing ID (`99999`) and malformed string (`'14abc'`) -> HTTP `400` with zero fallback substitution.
5. **General Care inactive-row handling:** Zero active departments + inactive `'General Care'` (`55`) -> HTTP `400`, rolled back, zero reactivation or submission creation.
6. **Concurrent General Care creation behavior:** Parallel `Promise.all` requests serialized through `pg_advisory_xact_lock($1)` in stateful mock DB -> both succeed (`200`), lock called twice, only `1` `'General Care'` department row inserted (`id: 91`).
7. **Migration duplicate-active-department preflight check:** Inspects `database_migration_phase2c_visits_and_departments.sql` ordering (`DO $$` `RAISE EXCEPTION` strictly before `CREATE UNIQUE INDEX`), exact `GROUP BY hospital_id, LOWER(TRIM(department_name))` + `WHERE COALESCE(is_active, true) = true`, zero destructive department SQL statements, plus normalization assertions distinguishing inactive duplicate `Neurology` vs active duplicates.
8. **Legacy referral isolation:** Repeat visitor (`UH10`) with post-migration zero-referral Visit #2 (`202`) + legacy Visit #1 (`200`) and unresolved `NULL`-`submission_id` referral -> both return `whyChooseUs: []`, while single-visit legacy patient (`UH30`, `300`) preserves `['Corporate']`.

---

## 4. Verification Status & Results

| Verification Check | Exact Command / Scope | Status | Result Details |
|---|---|---|---|
| Repository test suite (Mocked DB) | `npm test` (`tests/hms.test.mjs`) | **PASS** *(Mocked DB)* | **`25` tests across `6` suites: `25` passed, `0` failed, `0` skipped** (`578.97ms`). Note: mocks `api/_lib/db.js`, DOM globals, and TS stripping. |
| TypeScript check | `& ".\frontend_source\node_modules\.bin\tsc.cmd" -p frontend_source/tsconfig.json --noEmit` | **PASS** | `TSC_EXIT:0` (`0` compiler errors). |
| API JavaScript syntax checks | `node --check` on all `api/**/*.js` | **PASS** | `SYNTAX_OK:13` (`0` syntax errors). |
| Top-level Vercel API route count | File count in `api/*.js` | **PASS** | `TOP_LEVEL_API_COUNT:9` (`<= 12` Vercel Hobby limit). |
| Frontend production build & sync | `npm run build` (`vite build && node sync-dist.js`) | **PASS** | `BUILD_EXIT:0`; `1936` modules built (`4.05s`); synced `index-CQKa8R62.js` (`740.93 kB`) and `index-C25XGJ69.css` (`158.53 kB`) to `frontend/` and `public/`. |
| PII & static data scan | Scanned `frontend_source/src`, `api/`, and built JS assets | **PASS** | `ASSET_JS_FILES:3; PII_HITS:0; SOURCEMAPS:0; SRC_HITS:0`. |
| Department validation & inactive guard | Code + mocked tests in `api/submit-feedback.js` & `tests/hms.test.mjs` | **PASS** *(Code + Mocked)* | Rejects inactive/cross-hospital/nonexistent `department_id`, inactive `department_name`, and inactive `'General Care'` fallback without substitution or auto-reactivation. |
| Migration preflight duplicate check | SQL structure review + `tests/hms.test.mjs` | **PASS** *(Static/Mocked)* | Preflight `DO $$` runs cleanly before `CREATE UNIQUE INDEX` with matching normalization/active predicate. |
| Legacy referral isolation | Code + mocked tests in `api/get-responses.js` & `tests/hms.test.mjs` | **PASS** *(Code + Mocked)* | Zero-referral post-migration visits and multi-visit patients do not inherit unresolved `NULL`-`submission_id` referrals. |
| Live PostgreSQL integration & Browser E2E | `.env` / `DATABASE_URL` environment check | **NOT VERIFIED** | `HAS_ENV_DB:False; ENV_DATABASE_URL:False`. Actual PostgreSQL index creation, PL/pgSQL `DO $$` exception behavior, real `pg_advisory_xact_lock` contention, and browser flows remain unverified locally. |

---

## 5. Remaining Limitations

1. **Live PostgreSQL Execution (`NOT VERIFIED`):** All `25` repository tests use mocked `pg` clients/pools rather than a live PostgreSQL instance. The PL/pgSQL preflight `DO $$` block, partial index `idx_department_hospital_active_name_unique`, `fk_referral_submission`, `uq_patient_uhid` constraint scope, and concurrent advisory locking should be verified in a staging PostgreSQL database during maintenance-window rollout.
2. **Pre-Existing Duplicate Active Departments Require Manual Resolution:** By design (Task 2 #3), if staging/production contains duplicate active rows for the same `(hospital_id, LOWER(TRIM(department_name)))`, `database_migration_phase2c_visits_and_departments.sql` will abort cleanly until an administrator manually reviews and resolves those rows.
3. **Frontend Department Error Messaging:** Rejecting an explicitly invalid or inactive department returns HTTP `400`/`403` JSON `{ success: false, message }` safely; end-to-end browser toast rendering against a live API was not executed locally.

---

**Recommendation:** **`READY FOR FINAL INDEPENDENT REVIEW`**
