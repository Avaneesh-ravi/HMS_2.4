# HMS 2.4 — Independent Phase 2C Final Verification Report

**Audit Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4` (Workspace: `C:\xampp\htdocs\HMS_V6.6\`)  
**Branch / Base Commit:** `main` @ `8fb1f09` (Backup branch: `backup/before-hms-corrections`)  
**Audit Scope:** Read-only independent code review and check execution for all Phase 2C changes (no source code modified, no SQL migrations executed, no commits/pushes/deployments).

---

## Executive Decision: **HOLD — TARGETED CORRECTIONS & TEST PARITY RECOMMENDED**

Phase 2C fixed several genuine multi-visit and isolation bugs (`deduplicateResponses`, submission-first Office Use keying, hospital-scoped storage keys, `save-office-use` HTTP `400` + backend confirmation, `get-responses` `Date` `todayResponses`), and all static checks pass (`tsc --noEmit` exit `0`, `npm test` `13/13`, `node --check` `13/13`, Vite build pass, `9` API routes, `0` PII in built JS assets).

However, **independent review identified concrete issues** that prevent an unconditional PASS:
1. **`api/submit-feedback.js` (`lines 131-159`) [FAIL — Concurrency & Inactive Dept Race]:** Creating `'General Care'` (or new `targetDeptName`) lacks concurrency protection and only queries `is_active = true`; simultaneous submissions for a hospital without active departments—or with an inactive `'General Care'` row—will insert duplicate department rows (`department` has no unique constraint on `(hospital_id, department_name)` in `database_schema.sql:41-48`).
2. **Repeat-Visit `patient` Metadata & `referral` Overwrite (`api/submit-feedback.js:163-185, 341-351`) [FAIL — Pre-existing Schema/Query Coupling]:** Repeat submissions for the same `uhid` overwrite `patient.op_no`, `patient.op_date`, `patient.ip_no`, `admission_date`, `discharge_date`, and `DELETE FROM referral WHERE patient_id = $1`, causing older visits in `get-responses.js` to inherit the latest visit's OP/IP dates and referral sources.
3. **Test Coverage Regression (`tests/hms.test.mjs`: `13` tests vs Phase 2B `21` tests) [FAIL — Dropped Regressions]:** Replacing the external 21-test suite with `13` tests dropped `8` active assertions (pre-migration `ratings.submission_id` fallback, `get-responses` 200 empty vs 500 DB error, `get-questions` cold-start EN/TA/star/trigger verification, `get-patient` valid lookup + no-wildcard SQL check, `save-office-use` GET `405`, across-API inactive hospital `400` sweep, and optional `op_date` / `why_choose_us` omit check), and provides only source-string assertions (not runtime tests) for `export.service.ts`, `printService.ts`, and `deduplicateResponses`.
4. **Dead Mock Array & Static Dashboard Trend Labels Remaining in `AdminDashboard.tsx` (`lines 655-781`, `2312`, `2326`, `2370`) [Minor FAIL / Hygiene]:** Unused `mockResponses` (3 fake patients) remains in source (tree-shaken out of production JS bundle); Overview trend subtitles remain static strings (`↑ 8% this month`, etc.).
5. **Live PostgreSQL & Browser E2E Verification [NOT VERIFIED]:** Environment-blocked locally (`.env` / `DATABASE_URL` absent).

---

## 1. Critical Scenario Findings (`PASS` / `FAIL` / `NOT VERIFIED`)

### A. Repeat Submissions
| Check | Status | File & Line Evidence | Audit Notes |
|---|---|---|---|
| Dashboard preserves multiple visits for same UHID | **PASS** | `frontend_source/src/app/components/AdminDashboard.tsx:377-413`, `955-961` | `deduplicateResponses` now tracks `seenIds` (`r.id`) rather than `seenIds.has(uhid)`. Local `newSubs` reconciliation also checks `fetchedIds` (`id`) instead of `fetchedUhids`. |
| Ratings, Yes/No, Suggestions, Appreciations stay per submission | **PASS** *(code)* / **NOT VERIFIED** *(live DB)* | `api/submit-feedback.js:187-339`; `api/get-responses.js:91-193` | Stored & queried by `submission_id`. Minor legacy edge case (`api/get-responses.js:187-189`): if a new submission ever had `0` `submission_id` ratings AND prior unresolved `submission_id IS NULL` rows exist for that `patient_id`, it would attach `legacyRatingsByPat[r.patient_id]`. |
| Office Use / CAPA isolated per submission across UI, API, export & print | **PASS** | `AdminDashboard.tsx:419-440`, `909-926`, `1111-1208`, `4444-4562`, `4710-4720`; `export.service.ts:180, 330`; `printService.ts:361-364, 557-558` | All lookups prioritize `String(r.id)` and fall back to `uhid` only when `id` is absent. `persistOfficeUseRecord` keys `officeUseByResponse` by `respId` when present. |
| Patient OP/IP visit fields & referral (`why_choose_us`) across repeat visits | **FAIL** | `api/submit-feedback.js:163-185`, `341-351`; `api/get-responses.js:63-69`, `165-184` | Pre-existing schema coupling: `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE` overwrites `op_no`, `op_date`, `ip_no`, `admission_date`, `discharge_date` on `patient`, and `DELETE FROM referral WHERE patient_id = $1` replaces all prior referrals. Repeat visits therefore share the newest visit's dates/OP/IP numbers and referral reasons. *(Also, if `uq_patient_uhid` in DB is global on `uhid` alone rather than `(uhid, hospital_id)`, line 177 `hospital_id = EXCLUDED.hospital_id` reassigns the patient row's hospital.)* |

### B. Hospital Isolation
| Check | Status | File & Line Evidence | Audit Notes |
|---|---|---|---|
| Hospital A cannot access Hospital B responses, patients, config, or CAPA | **PASS** *(code + mocked)* / **NOT VERIFIED** *(live DB)* | `api/_lib/auth.js:119-146`; `api/get-patient.js:53-58`; `api/get-responses.js:18-28`; `api/save-questions.js:26-35`; `api/save-branding.js:23-32`; `api/save-office-use.js:33-76` | `requireAdminAuth` and `get-patient.js` enforce `claims.hospital_id === hospitalId` for non-SuperAdmins. `save-office-use.js:52-55` now scopes UHID fallback lookup with `AND fs.hospital_id = $2`. *(Minor edge case: at `api/save-office-use.js:69-76`, if a non-SuperAdmin passes a non-existent `submission_id`, `ownerRes.rows.length === 0` bypasses the `403` owner check and creates a dangling `complaint_review` row.)* |
| Inactive hospitals cannot be selected or accessed | **PASS** *(mocked)* / **NOT VERIFIED** *(live DB)* | `api/get-hospitals.js:17`; `api/_lib/request.js:41-58`; `api/login-ajax.js:169-182` | Numeric and slug/code hospital IDs both query `COALESCE(LOWER(TRIM(status)), 'active') = 'active'`. |
| `localStorage` & switching hospitals isolation | **PASS** | `App.tsx:516-548, 702-795`; `AdminDashboard.tsx:410-420, 580-615, 871-887, 945-948, 2652-2690` | Unscoped `hms_saved_office_use`, `hms_layout_mode`, `hms_combine_pages`, `hms_saved_departments`, and `hms_has_custom_branding_hospital_*` removed; `filterResponsesByHospital` returns `false` when `hospital_id` is missing if `targetHid` is set. |

### C. Department Handling
| Check | Status | File & Line Evidence | Audit Notes |
|---|---|---|---|
| `'General Care'` fallback when no active departments exist | **FAIL** | `api/submit-feedback.js:145-159`; `database_schema.sql:41-48` | Two issues: (1) Query filters `AND is_active = true`, so if `'General Care'` already exists with `is_active = false`, `submit-feedback.js` inserts a duplicate `'General Care'` row instead of checking/reactivating it; (2) Under **simultaneous submissions** on a hospital with zero departments, both transactions pass `SELECT ... LIMIT 1` with 0 rows and both insert `'General Care'`, creating duplicate rows (`department` lacks a unique constraint on `(hospital_id, department_name)`). Same concurrent-insert race exists on `targetDeptName` at `lines 131-143`. |
| Existing department records preserved (not overwritten) | **PASS** | `api/submit-feedback.js:135-137`; `api/save-questions.js:89-120` | Existing `department_id` values are preserved; `save-questions.js` reactivates/inserts without deleting rows. *(Pre-existing note: `submit-feedback.js:132` still uses `OR hospital_id = 0` when matching named departments.)* |

### D. Feedback API Routing & Local XAMPP / PHP Compatibility
| Check | Status | File & Line Evidence | Audit Notes |
|---|---|---|---|
| `/api/submit-feedback` routing & error parsing | **PASS** | `App.tsx:1462-1495`; `vercel.json:45-71` | Tries `/api/submit-feedback` first, breaks immediately on `res.ok` or non-404 `4xx`, safely parses JSON, and surfaces real error toasts on failure. |
| Local XAMPP / PHP fallback workflow | **PASS** *(preserved)* / **Minor `500` double-POST caveat** | `App.tsx:1348-1353, 1462-1482`; `AdminDashboard.tsx:841-866, 1138-1158, 1277-1297, 1143-1179` | On local Apache/XAMPP hosts without Node `/api/submit-feedback` (404), loop falls through to `getApiUrl('submit-feedback.php')`. **Caveat:** On Vercel (where `vercel.json` maps both `/api/submit-feedback` and `/api/backend/process/submit-feedback.php` to `api/submit-feedback.js`), an HTTP `500` DB failure does not break the loop, causing a duplicate second POST to the same failing serverless handler. Same pattern exists for HTTP `500` retries in `AdminDashboard.tsx` write loops. |

### E. Authentication & Session Expiry
| Check | Status | File & Line Evidence | Audit Notes |
|---|---|---|---|
| Unauthorized requests blocked on patient & admin endpoints | **PASS** *(code + mocked)* | `api/get-patient.js:22-32`; `api/login-ajax.js:63-98`; `api/_lib/auth.js:119-146` | All private endpoints verify HS256 JWT tokens cleanly. |
| Expired sessions redirect/prompt re-login cleanly | **PASS** | `App.tsx:983-996`; `AdminDashboard.tsx:852-858, 1146-1152, 1168-1172, 1285-1290` | HTTP `401` on `get-responses`, `save-branding`, `save-questions`, `save-office-use`, and UHID `get-patient` clears session storage and invokes `onLogout?.()` / returns to `HospitalSelection`. |

### F. Reports, Exports, Print & Static Data Hygiene
| Check | Status | File & Line Evidence | Audit Notes |
|---|---|---|---|
| Excel, CSV, A4 & Print alignment with Dashboard submission data | **PASS** *(code review)* / **NOT VERIFIED** *(runtime)* | `export.service.ts:179-189, 329-338`; `printService.ts:361-364, 557-558`; `AdminDashboard.tsx:1640-1910` | Uses hospital-filtered `responses`, submission-first Office Use lookup, dynamic `hospitalName`, `'General Care'` fallback, and `'—'` incharge fallback. Pre-existing Overview trend subtitles (`↑ 8% this month`, `↑ 2% this week`, `↑ 12% vs yesterday` at `AdminDashboard.tsx:2312, 2326, 2370`) remain static labels. |
| Deleted static PII datasets & dead mock arrays | **PASS** *(bundles)* / **Minor FAIL** *(source)* | Deleted: `real_db_data.ts`, `fallback_data.js`; Residual source array: `AdminDashboard.tsx:655-781` | Built JS assets (`index-C1OhZwVj.js`) contain `0` PII hits because Vite tree-shakes the unused `mockResponses` array (`Rajesh Kumar`, `Priya Menon`, `Mohammed Ali`), **but `mockResponses` still exists in `AdminDashboard.tsx:655-781`**. |

---

## 2. Test Coverage Comparison: Phase 2B (`21` tests) vs Phase 2C (`13` tests)

Compared `C:/Users/Avaneesh R/.gemini/antigravity/brain/bc971c67-ef2f-430e-9bdb-d55411fa02a4/scratch/phase2a.test.mjs` (`21` tests) against `tests/hms.test.mjs` (`13` tests):

- **Reproducibility:** **PASS** — `npm test` (`node --experimental-test-module-mocks --test tests/hms.test.mjs`) executes portably using `import.meta.dirname` with zero external path dependencies (`13/13` passed in `301.42ms`).
- **Retained Test Coverage (`13` tests in `tests/hms.test.mjs`):**
  - `request.js`: strict integer resolution, active DB lookup + inactive rejection, `validateHospitalId`, JSON/urlencoded/multipart parsing (`4` tests).
  - `save-questions.js`: 8-column `rating_question` fallback INSERT (`1` test) and `500` rollback (`1` test).
  - `save-branding.js`: `500` failure without fake `200` (`1` test).
  - `submit-feedback.js`: saves `op_date`, `ratings.submission_id`, `why_choose_us`, auto-creates `'General Care'` (`1` test), `500` rollback (`1` test).
  - `get-responses.js`: repeat visits separated by `submission_id` + live `Date` `todayResponses` count (`1` test).
  - Consolidated auth/isolation: `get-patient` `401`/`403` + `save-office-use` `400` + `fs.hospital_id` scoping (`1` test); `login-ajax` inactive hospital `401` + `get-hospitals`/`get-questions` `500` (`1` test); frontend source isolation & repeat-visit checks (`1` test).
- **Previously Passing Tests Removed / Dropped in Phase 2C (`8` omitted scenarios):**
  1. `get-responses.js` pre-migration fallback when `ratings.submission_id` column does not exist (`has_sub_id: false`).
  2. `get-responses.js` empty DB (`200 []`) vs DB outage (`500`) distinction test.
  3. `submit-feedback.js` missing optional `op_date: ''` and missing `why_choose_us` edge case + dynamic `feedback_form_id` resolution when omitted.
  4. `get-questions.js` cold-start DB retrieval preserving EN/TA labels, `ratingMode: 'star'`, `cardColor`, `describeIssueTrigger`, ordering, and empty `[]` return.
  5. `get-patient.js` valid `200` DB lookup via slug (`kauvery`) asserting exact `LOWER(TRIM(uhid))` SQL without `ILIKE` / `hospital_id = 0`.
  6. Inactive/nonexistent numeric (`'99'`) & slug (`'inactive-slug'`) `400` rejection across all 6 data endpoints (`get-questions`, `submit-feedback`, `get-responses`, `save-questions`, `save-branding`, `get-patient`).
  7. `save-office-use.js` `GET` `405` rejection.
  8. `App.tsx` `handleUhidBlur` `401`/`403` cleanup & `AdminDashboard.tsx` `isLoadingResponses ?` UI source assertions.
- **Unverified Scenarios Not Yet Tested:**
  - Runtime output verification of `export.service.ts` (`generateFeedbackReportExcel`/`generateFeedbackReportCSV`) and `printService.ts` (`printFeedbackReport`) with multi-visit patients (currently checked only by `fs.readFileSync` substring assertions).
  - Runtime test of `AdminDashboard.tsx` `deduplicateResponses`.
  - Concurrency / race simulation on `submit-feedback.js` `department` fallback insert.
  - Real PostgreSQL schema, constraint, and end-to-end UI tests (**NOT VERIFIED** — no DB credentials in workspace).

---

## 3. Verification Commands Re-Run During Review (Zero Code Edits)

| Verification Check | Command | Outcome | Exact Output |
|---|---|---|---|
| TypeScript check | `.\frontend_source\node_modules\.bin\tsc.cmd -p frontend_source/tsconfig.json --noEmit` | **PASS** | `TSC_EXIT: 0` (`0` errors) |
| Repository test suite (mocked DB) | `npm test` | **PASS** | `4` suites, `13` tests: `13` passed, `0` failed, `0` skipped (`301.42ms`) |
| API JS syntax & route count | `node --check` on `api/**/*.js` + top-level `api/*.js` count | **PASS** | `SYNTAX_OK: 13 files checked`; `TOP_LEVEL_API_COUNT: 9` (`<= 12`) |
| Frontend production build & sync | `npm run build` (`vite build && node sync-dist.js`) | **PASS** | `1,936` modules built (`4.27s`); `index-C1OhZwVj.js` (`739.10 kB`), `index-_1GAFhNX.css` (`158.44 kB`) synced to `frontend/` & `public/` |
| Static PII & hardcoded ID scans | PowerShell `Select-String` across `frontend_source/src`, `api/`, & built `*.js` assets | **PARTIAL / NOTE** | `ASSET_JS_FILES: 3; PII_HITS: 0`; **`4` source hits in `AdminDashboard.tsx:655-740`** for unused dead `mockResponses` array (`Rajesh Kumar`, `Priya Menon`, `Mohammed Ali`); `0` hits for `apl-8092`, `cmc-4719`, `gov-3185`, `apollo-hospital`, `30,31,32`, `40,41,42`. |
| Live PostgreSQL & Browser E2E | N/A | **NOT VERIFIED** | `.env` / `DATABASE_URL` absent in local workspace |

---

## 4. Recommended Actions Before Proceeding to Phase 2D

1. **Fix `api/submit-feedback.js:131-159` department lookup race & inactive-department check:** Query without restricting to `is_active = true` first (`SELECT department_id, is_active ... WHERE hospital_id = $1 AND TRIM(LOWER(department_name)) = 'general care'`), reactivate if `is_active = false`, and guard concurrent inserts against duplicates (e.g., transactional advisory lock `pg_advisory_xact_lock(hospitalId)` or DB unique index `(hospital_id, LOWER(TRIM(department_name)))` via migration).
2. **Restore missing Phase 2B unit tests in `tests/hms.test.mjs`** (the `8` dropped cases listed in Section 2) and add runtime unit tests for `export.service.ts` multi-visit CAPA output and `App.tsx` HTTP `500` non-double-POST guard.
3. **Remove dead `mockResponses` array from `AdminDashboard.tsx:655-781`** and check whether non-SuperAdmin `save-office-use.js:74` should return `404` when `ownerRes.rows.length === 0`.
4. **Live DB Validation Checklist (Required on Staging/Production):** Apply `database_migration_phase2a_ratings.sql`, verify `uq_patient_uhid` constraint scope, decide whether `referral` / visit snapshots should become per-`submission_id`, and run live end-to-end smoke tests across multiple hospitals and repeat UHID visits.
