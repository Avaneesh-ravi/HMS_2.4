# HMS 2.4 — Phase 2C Final Independent Approval Review

**Review Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4`  
**Branch / Base Commit:** `main` @ `8fb1f09` (Backup branch: `backup/before-hms-corrections`)  
**Workspace:** `C:\xampp\htdocs\HMS_V6.6\`  
**Review Scope:** Strictly read-only independent verification following `docs/PHASE_2C_TARGETED_CORRECTION_REPORT.md` (zero source code, test, schema, or migration edits; zero SQL executed; zero commits, pushes, or deployments; Phase 2D not started).

---

## Executive Decision: **`APPROVED FOR PHASE 2D`**

*(Note: **Do NOT deploy to production without first running live PostgreSQL staging verification and controlled migration execution**, as all automated tests in the local workspace use mocked `pg` clients/pools rather than a live PostgreSQL server.)*

All blockers raised in [PHASE_2C_APPROVAL_REVIEW.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2C_APPROVAL_REVIEW.md) have been verified directly in source code, migration SQL, and test cases:
- Every department assignment path in `api/submit-feedback.js` strictly enforces hospital ownership (`403` on cross-hospital explicit `department_id`, `hospital_id = $2` on name/fallback lookups) and active status (`400` on inactive ID/name/fallback without auto-reactivation or silent fallback substitution).
- `pg_advisory_xact_lock($1)` and explicit `ROLLBACK` on every validation rejection remain intact.
- `database_migration_phase2c_visits_and_departments.sql` uses the exact matching expression `(hospital_id, LOWER(TRIM(department_name))) WHERE COALESCE(is_active, true) = true` across preflight check, unique index, and read-only diagnostics, aborting cleanly via `RAISE EXCEPTION` without mutating or deleting rows if duplicate active departments exist.
- `api/get-responses.js` prevents zero-referral post-migration visits and multi-visit patients from inheriting unresolved `NULL`-`submission_id` legacy referrals while preserving single-visit historical records.
- All Phase 2B/2C safeguards, TypeScript compilation (`0` errors), API syntax (`13/13`), Vercel route limit (`9 <= 12`), Vite production build/sync, and PII/static scans (`0` hits) remain intact.

---

## 1. Department Assignment Paths, Ownership & Active Status ([api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L95-L259))

| Path / Behavior | Status | File & Line Evidence | Evidence & Reasoning |
|---|---|---|---|
| **Path A: Explicit `body.department_id`** | **PASS** *(Code + Mocked)* | `api/submit-feedback.js:149-192` | Validates strict positive 32-bit integer (`/^[1-9]\d*$/`, `<= 2147483647`; rejects malformed/non-positive with `ROLLBACK` + HTTP `400`). Queries `department WHERE department_id = $1`. Rejects missing ID (`400`, `lines 170-175`), cross-hospital mismatch `Number(explicitDept.hospital_id) !== Number(hospitalId)` (`403`, `lines 178-184`), and `is_active === false` (`400`, `lines 185-191`). Never silently substitutes another department. |
| **Path B: Named department (`targetDeptName` from `body.department_name`/`department`/`appreciations`)** | **PASS** *(Code + Mocked)* | `api/submit-feedback.js:96-102, 194-222` | Acquires `pg_advisory_xact_lock($1)` for `hospitalId` (`line 194`). Queries `(TRIM(LOWER(department_name)) = TRIM(LOWER($1)) OR department_code = $1) AND hospital_id = $2` ordered by `COALESCE(is_active, true) DESC, department_id ASC LIMIT 1` (`lines 198-206`). If matched and top row has `is_active === false`, rejects with `ROLLBACK` + HTTP `400` without reactivating (`lines 208-214`). Inserts active department only when no active or inactive match exists (`lines 217-221`). *(Minor edge case: if a hospital creates and later explicitly deactivates a department literally named `'OPD / Outpatient'` or `'IPD / Inpatient'` used as default in `App.tsx:1372`, submissions carrying that deactivated name will receive HTTP `400 Selected department is inactive.` safely rather than reactivating or bypassing inactive checks.)* |
| **Path C: Default `'General Care'` fallback (when `department_id` & `targetDeptName` omitted)** | **PASS** *(Code + Mocked)* | `api/submit-feedback.js:224-258` | Acquires `pg_advisory_xact_lock($1)` (`line 194`). Selects earliest active department for `hospital_id` first (`COALESCE(is_active, true) = true`, `lines 225-235`). If `0` active departments exist, checks `TRIM(LOWER(department_name)) = 'general care'` (`lines 237-244`). If any row is found (necessarily inactive since Step 1 returned 0 active rows), rolls back and returns HTTP `400` (`lines 245-251`) without reactivating or linking. Only creates `'General Care'` (`is_active = true`) once if neither active departments nor an inactive `'General Care'` row exist (`lines 252-256`). |

---

## 2. General Care Concurrency, Inactive-Row Behavior & Transaction Rollback

| Check Item | Status | File & Line Evidence | Evidence & Reasoning |
|---|---|---|---|
| **Transaction advisory lock & concurrency** | **PASS** *(Code + Mocked Promise Chain)* / **NOT VERIFIED** *(Live PostgreSQL)* | `api/submit-feedback.js:106, 194, 461`; `tests/hms.test.mjs:451-507` | Lock `SELECT pg_advisory_xact_lock($1)` (`[hospitalId]`) executes inside `BEGIN ... COMMIT`, serializing concurrent requests for the same hospital at DB transaction level before reading/inserting `department`. Local `Promise.all` mock test exercises serialization logic (`lockCalls === 2`, `deptTable.length === 1`), while actual PostgreSQL lock contention remains unverified locally. |
| **Inactive General Care handling** | **PASS** *(Code + Mocked)* | `api/submit-feedback.js:237-251`; `tests/hms.test.mjs:425-450` | Inactive `'General Care'` is never reactivated (`0` `UPDATE department`), never duplicated (`0` `INSERT INTO department`), and never attached to `feedback_submission` (`0` inserts; returns HTTP `400`). |
| **Transaction rollback & client cleanup** | **PASS** *(Code + Mocked)* | `api/submit-feedback.js:156, 171, 179, 186, 209, 246, 468-473` | Every early `400`/`403` exit executes `await client.query('ROLLBACK')`; thrown transaction exceptions execute `ROLLBACK` in `catch` (`line 469`); `finally { client.release(); }` (`line 472`) ensures zero leaked pool connections. |

---

## 3. Migration Preflight & Unique Index Expression Parity ([database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql#L50-L113))

| Check Item | Status | File & Line Evidence | Evidence & Reasoning |
|---|---|---|---|
| **Preflight vs Unique Index exact expression match** | **PASS** | `database_migration_phase2c_visits_and_departments.sql:70-76, 88-90, 106-112` | Preflight query groups `FROM public.department WHERE COALESCE(is_active, true) = true GROUP BY hospital_id, LOWER(TRIM(department_name)) HAVING COUNT(*) > 1`. Unique index defines `ON public.department (hospital_id, LOWER(TRIM(department_name))) WHERE COALESCE(is_active, true) = true`. Read-only diagnostic query #2 (`lines 106-112`) uses the identical grouping and predicate, matching `COALESCE(is_active, true) = true` & `LOWER`/`TRIM` semantics in `api/submit-feedback.js:201, 228` and `api/get-responses.js:55`. |
| **Schema types & FK idempotency** | **PASS** | `database_migration_phase2c_visits_and_departments.sql:19-48`; `database_schema.sql:110, 183-187, 230` | All `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, `pg_constraint` `IF NOT EXISTS` check for `fk_referral_submission`, `CREATE INDEX IF NOT EXISTS idx_referral_submission_id`, and `CREATE UNIQUE INDEX IF NOT EXISTS idx_department_hospital_active_name_unique` are idempotent and type-compatible with `patient`, `feedback_submission`, and `referral`. |

---

## 4. Migration Behavior When Duplicate Active Departments Exist (Static Analysis — Unexecuted)

| Check Item | Status | File & Line Evidence | Evidence & Reasoning |
|---|---|---|---|
| **Abort cleanly with diagnostic without mutation** | **PASS** *(Static Inspection)* / **NOT VERIFIED** *(Live PostgreSQL)* | `database_migration_phase2c_visits_and_departments.sql:16, 56-92` | `DO $$` runs before `CREATE UNIQUE INDEX` inside `BEGIN; ... COMMIT;`. If `COUNT(*) > 1` matches any `(hospital_id, LOWER(TRIM(department_name)))` where `COALESCE(is_active, true) = true`, `v_duplicates` collects `hospital_id`, `normalized_name`, `row_count`, and ordered `department_id`s (`STRING_AGG`) and executes `RAISE EXCEPTION`. PostgreSQL rolls back the entire transaction cleanly before `CREATE UNIQUE INDEX` runs. Zero automated `DELETE`, `UPDATE`, `RENAME`, or `DROP` statements exist in the migration. *(Note: historical inactive duplicates such as `Neurology` IDs `14` & `15` `is_active = FALSE` in `database_dump_with_data.sql:124-125` do not fail preflight or index creation because `COALESCE(is_active, true) = true` excludes them.)* |

---

## 5. Referral Retrieval Tracing ([api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js#L184-L242))

| Scenario | Status | File & Line Evidence | Evidence & Reasoning |
|---|---|---|---|
| **First-time patient (post-migration, with/without referral)** | **PASS** *(Code + Mocked)* / **NOT VERIFIED** *(Live DB)* | `api/get-responses.js:211-216, 239-241` | Referrals written with `submission_id` populate `referralBySub[r.submission_id]`. Zero-referral new submissions have empty `referralBySub` and empty `legacyReferralByPat`, returning `[]`. |
| **First-time patient (legacy single visit, `submission_id IS NULL`)** | **PASS** *(Code + Mocked)* | `api/get-responses.js:218-221, 232-241` | `hasPerSubVisitData` is `false`, `patHasScopedReferrals[patient_id]` is falsy, `subCountByPat[patient_id]` is `1 <= 1`, so `allowLegacyReferralFallback` is `true` and returns `legacyReferralByPat[patient_id]` unchanged. |
| **Repeat-visit patient (2 visits with distinct scoped referrals)** | **PASS** *(Code + Mocked)* | `api/get-responses.js:211-216, 239-241` | `referralBySub[subId]` isolates Visit #1 and Visit #2 referrals strictly by `submission_id`. |
| **Repeat-visit patient where newer visit has zero referrals & older visit had legacy `NULL` `submission_id`** | **PASS** *(Code + Mocked)* | `api/get-responses.js:232-241` | `allowLegacyReferralFallback` evaluates `!patHasScopedReferrals[r.patient_id] && !hasPerSubVisitData && (!hasRefSubId || (subCountByPat[r.patient_id] || 0) <= 1)`. On a newer post-migration visit (`hasPerSubVisitData` true and `subCountByPat > 1`), `allowLegacyReferralFallback` is `false`, so zero-referral Visit #2 returns `[]` cleanly; Visit #1 (when repeat submissions exist on migrated DB) also returns `[]` rather than guessing historical links. *(Pre-existing edge case noted: `legacyRatingsByPat` at `lines 226-228` remains unchanged — if a zero-rating submission shared `patient_id` with an unresolved legacy rating row, `rawR` would still read `legacyRatingsByPat`; low practical risk since submitted feedback requires ratings.)* |

---

## 6. Test Inspection: Behavioral Mocks vs Static Checks ([tests/hms.test.mjs](file:///c:/xampp/htdocs/HMS_V6.6/tests/hms.test.mjs))

Inspected all `1,313` lines (`25` tests across `6` suites; `25` passed, `0` failed, `0` skipped in `582.41ms`):

- **Mocked-DB Behavioral Handler Tests (`22` tests):** Execute real API module handlers (`api/_lib/request.js`, `api/save-questions.js`, `api/save-branding.js`, `api/submit-feedback.js`, `api/get-responses.js`, `api/get-questions.js`, `api/get-hospitals.js`, `api/get-patient.js`, `api/login-ajax.js`, `api/save-office-use.js`) against `mock.module(apiUrl('_lib/db.js'))`.
  - Includes department validation behavioral checks (`lines 509-581`: `14` active `200`, `15` inactive ID `400`, `'Old Ortho'` inactive name `400`, `25` cross-hospital `403`, `99999` nonexistent `400`, `'14abc'` malformed `400`), inactive `'General Care'` rejection (`lines 425-450`), Promise-chain advisory lock simulation (`lines 451-507`), zero-referral multi-visit legacy referral isolation (`lines 789-835`), and all 8 restored Phase 2B API scenarios.
  - **Mocking Caveat:** Mock DB handlers do not run real PostgreSQL SQL parsing, `pg_advisory_xact_lock`, unique index constraints, foreign keys, or trigger/sequence defaults.
- **Runtime Unit Test with Mock DOM (`1` test — `lines 1153-1283`):** Uses Node `stripTypeScriptTypes` to run actual [export.service.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/export.service.ts) and [printService.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/printService.ts) functions against repeat-visit objects (`201` vs `202`) with mocked `globalThis.document`.
- **Static SQL / Source-Text Checks (`2` tests — `lines 583-621` & `1285-1312`):**
  - `lines 583-621`: Reads `database_migration_phase2c_visits_and_departments.sql` text to verify preflight ordering before index, normalization expression, zero destructive SQL on `department`, plus a local JS helper simulating active vs inactive duplicates (static check, **not** PostgreSQL execution).
  - `lines 1285-1312`: Source-text checks confirming deletion of `real_db_data.ts` & `fallback_data.js`, removal of `mockResponses`/static Overview trends in `AdminDashboard.tsx`, hospital-scoped storage keys, and retention of `401`/`403` & `isLoadingResponses` guards.

---

## 7. Continuity of Phase 2B & Phase 2C Safeguards + Final Verification Output

Every Phase 2B and Phase 2C safeguard verified in prior checks remains intact (`git status -s` shows zero unauthorized deletions or re-introductions):
- Deleted PII datasets (`frontend_source/src/app/real_db_data.ts`, `api/_lib/fallback_data.js`) remain deleted; `0` PII/hardcoded hits across source and built JS assets.
- `api/_lib/request.js` validates active hospitals (`COALESCE(LOWER(TRIM(status)), 'active') = 'active'`) without silent fallback.
- `api/save-office-use.js` enforces auth, `404` non-existent submission check, `403` hospital isolation, and `RETURNING submission_id`.
- `AdminDashboard.tsx` preserves hospital-scoped storage, real computed KPI trend labels, `deduplicateResponses` by `id`, and submission-scoped Office Use state.

### Read-Only Verification Results (Executed During This Review)

| Check | Command | Outcome | Exact Output |
|---|---|---|---|
| **Repository Test Suite** | `npm test` (`tests/hms.test.mjs`) | **PASS** *(Mocked)* | `25` tests, `6` suites: `25` passed, `0` failed, `0` skipped (`582.41ms`) |
| **TypeScript Compiler** | `& ".\frontend_source\node_modules\.bin\tsc.cmd" -p frontend_source/tsconfig.json --noEmit` | **PASS** | `TSC_EXIT:0` (`0` errors) |
| **API Syntax Check** | `node --check` on `api/**/*.js` | **PASS** | `SYNTAX_OK:13` (`0` errors) |
| **Vercel Top-Level API Route Count** | `Get-ChildItem api/*.js` | **PASS** | `TOP_LEVEL_API_COUNT:9` (`<= 12` Hobby limit) |
| **Frontend Production Build** | `npm run build` (`vite build && node sync-dist.js`) | **PASS** | `BUILD_EXIT:0`; `1936` modules (`4.01s`); synced `index-CQKa8R62.js` (`740.93 kB`) & `index-C25XGJ69.css` (`158.53 kB`) to `frontend/` & `public/` |
| **PII & Static Data Scan** | PowerShell regex scan across `frontend_source/src`, `api/`, & built JS assets | **PASS** | `ASSET_JS_FILES:3; PII_HITS:0; SOURCEMAPS:0; SRC_HITS:0` |
| **Live PostgreSQL & Browser E2E** | `.env` / `DATABASE_URL` check | **NOT VERIFIED** | `HAS_ENV_DB:False; ENV_DATABASE_URL:False` (blocked locally without DB credentials) |

---

## Remaining Risks Before Staging / Production Release

1. **Live PostgreSQL Verification Pending (`NOT VERIFIED`):** Prior to deployment, run [database_migration_phase2a_ratings.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2a_ratings.sql) and [database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql) against a staging PostgreSQL snapshot to confirm zero pre-existing duplicate active departments, verify `uq_patient_uhid` constraint scope, and test concurrent advisory locking + repeat-visit UI/API flows end-to-end.
2. **Legacy Historical Records:** Pre-migration multi-visit records lacking `feedback_submission` OP/IP fields or `referral.submission_id` remain safely unresolved (`[]` / blank on repeat visits) unless manually reconciled.
3. **App.tsx Default Department String vs Deactivated Matching Name:** If an admin creates and later deactivates a department literally named `'OPD / Outpatient'` or `'IPD / Inpatient'` (and no appreciation department is chosen), `submit-feedback.js` will reject with HTTP `400` rather than reactivating or attaching to the inactive row.

---

**Final Decision:** **`APPROVED FOR PHASE 2D`**  
*(Code & mocked test quality satisfy Phase 2C requirements; production deployment remains gated on staging migration & live PostgreSQL smoke testing.)*
