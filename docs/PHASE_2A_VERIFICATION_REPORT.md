# HMS 2.4 – Phase 2A Independent Verification Report

**Verification Date:** 2026-12-09  
**Reviewed Branch / HEAD:** `main` @ `8fb1f09` (backup branch `backup/before-hms-corrections` intact at `8fb1f09`)  
**Verification Mode:** Read-only code audit + automated command re-execution (no source, schema, migration, or frontend files modified; no commits, pushes, deployments, or live SQL runs).

---

## Executive Summary & Verdict

| # | Verification Area | Status | Notes |
|---|---|---|---|
| 1 | Database migration | **PASS** *(static)* / **BLOCKED** *(live DB)* | Schema, types, FK, index, and non-guessing backfill policy verified cleanly against `database_schema.sql`; live execution blocked by missing DB credentials. |
| 2 | Feedback transaction | **PASS** | Single-client `BEGIN`/`COMMIT`/`ROLLBACK` and `submission_id` rating inserts verified; schema-level repeat-visit & idempotency risks documented. |
| 3 | Response retrieval | **PASS** | `submission_id`-scoped `ratings` grouping, legacy null fallback, `opDate`, and `referral` (`whyChooseUs`) verified. |
| 4 | API backward compatibility | **PASS** | All 8 refactored APIs preserve legacy payloads, slugs, defaults, and `requireAdminAuth` checks; route count stays at 9 (<= 12). |
| 5 | Error handling | **FAIL** *(Sensitive Error Exposure)* | False HTTP `200` on write errors is fixed, **but** raw `err.message` / `error.message` is returned in HTTP `500` JSON responses (`submit-feedback.js:363`, `save-questions.js:298`, `save-branding.js:72`); inline department quick-add/remove toasts remain optimistic (`AdminDashboard.tsx:2498, 2548`). |
| 6 | Testing & build | **PASS** *(unit/build)* / **BLOCKED** *(live DB)* | 14/14 syntax checks pass, 14/14 mocked unit tests pass, `npm run build` passes cleanly; live PostgreSQL integration tests remain **BLOCKED**; unit test gaps documented. |
| 7 | Final Git status | **PASS** | Only intended Phase 2A files modified/added; no unrelated source files touched; working tree uncommitted. |

**Recommendation on Proceeding to Phase 2B:** **HOLD — Fix the raw database `err.message` leakage (`Check 5`) first before starting Phase 2B.** Removing `error: err.message` from HTTP `500` responses in `api/submit-feedback.js:363`, `api/save-questions.js:298`, and `api/save-branding.js:72` is a small, isolated security fix that satisfies Check 5 cleanly before Phase 2B expands backend error handling to `get-responses.js`, `get-patient.js`, and `get-questions.js`.

---

## 1. Database Migration Verification — **PASS (Static) / BLOCKED (Live Execution)**

Checked [database_migration_phase2a_ratings.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2a_ratings.sql) and [database_schema.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_schema.sql):

- **Table & Primary Key Reference:** **PASS** — `database_migration_phase2a_ratings.sql:28-30` creates `FOREIGN KEY (submission_id) REFERENCES public.feedback_submission (submission_id) ON DELETE SET NULL ON UPDATE CASCADE`, matching `feedback_submission_pkey PRIMARY KEY (submission_id)` (`database_schema.sql:110, 119`).
- **Data Type Match:** **PASS** — `feedback_submission.submission_id` (`database_schema.sql:110`) and `ratings.submission_id` (`database_migration_phase2a_ratings.sql:17`, `database_schema.sql:209`) are both `BIGINT`. Column is nullable (`BIGINT NULL`).
- **Safety & Idempotency:** **PASS** — Wrapped in `BEGIN; ... COMMIT;` (`lines 13, 40`), uses `ADD COLUMN IF NOT EXISTS` (`line 16-17`), `pg_constraint` existence guard before creating `fk_ratings_submission` (`lines 20-34`), and `CREATE INDEX IF NOT EXISTS idx_ratings_submission_id` (`lines 37-38`). Consistent with `database_schema.sql` table-level PK conventions.
- **Legacy Ratings Preservation:** **PASS** — No `UPDATE` or heuristic backfill exists in the migration; historical rows remain `submission_id IS NULL` (`lines 6-10, 42-53`).
- **Live DB Execution:** **BLOCKED** — Local workspace has `.env` absent and `DATABASE_URL` / `DB_HOST` unset; live DB modification prohibited.

---

## 2. Feedback Transaction Verification — **PASS**

Traced [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js) lines `97-365`:

- **Atomicity & Rollback:** **PASS** — `BEGIN` (`line 99`) wraps department resolution/insert (`lines 102-126`), `patient` upsert (`lines 129-159`), `feedback_submission` insert (`lines 162-166`), `information_schema.columns` check (`lines 169-175`), `ratings` inserts (`lines 178-246`), `yesno_answer` inserts (`lines 249-302`), `suggestion` (`lines 305-310`), `appreciation` (`lines 313-330`), and `referral` delete/insert (`lines 333-342`), followed by `COMMIT` (`line 344`). Inner `catch (txErr)` invokes `ROLLBACK` (`lines 351-353`) and `finally` releases the client (`lines 354-356`).
- **Submission ID Assignment:** **PASS** — Every dynamic `rating_q_*` (`lines 208-212`) and fallback default rating (`lines 234-238`) inserts `submissionId` returned by `feedback_submission` (`line 166`) whenever `ratings.submission_id` exists (`hasRatingsSubmissionId` at `line 175`).
- **Documented Risks / Gaps (Schema & Concurrency):**
  1. **Repeat-Visit Overwrite on `patient` & `referral`:** Because `op_date`, `op_no`, `ip_no`, `admission_date`, and `discharge_date` reside on `patient` (upserted via `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE` at `lines 134-151`) and `referral` has only `patient_id` (`lines 334-340`), a repeat visit by the same `uhid` overwrites earlier visit metadata (`op_date`) and referral selections on that `patient_id`.
  2. **Cross-Hospital UHID Collision:** `patient` `ON CONFLICT ON CONSTRAINT uq_patient_uhid` (`lines 134, 151`) updates `hospital_id = EXCLUDED.hospital_id`, which could reassign a patient record if two hospitals ever share an identical `uhid`.
  3. **No Duplicate-Submission Idempotency Guard:** Retrying `POST /api/submit-feedback` creates a new `feedback_submission` (`lines 162-166`) on every request.
  4. **Unvalidated Rating Parse:** `parseInt(v, 10)` (`lines 211, 216, 237, 242`) does not guard against `NaN` if non-numeric input is sent.
  5. **Pre-existing Hardcoded Fallback Question IDs (`30-35`, `40-42`):** Lines `225-232` and `291-295` remain in place (scoped for Phase 2B cleanup per `docs/HMS_CORRECTION_PLAN.md:32`).

---

## 3. Response Retrieval Verification — **PASS**

Traced [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js):

- **Per-Submission Ratings Isolation:** **PASS** — `lines 122-157` check `ratings.submission_id` existence and query `WHERE r.submission_id = ANY($1::bigint[]) OR (r.submission_id IS NULL AND r.patient_id = ANY($2::bigint[]))`. Non-null `submission_id` rows map into `ratingsBySub[r.submission_id]`, while `submission_id IS NULL` rows map separately into `legacyRatingsByPat[r.patient_id]`. At `lines 217-219`, submissions with `ratingsBySub[r.submission_id]` never merge legacy ratings.
- **`opDate` & `whyChooseUs` Retrieval:** **PASS** — `p.op_date` is selected at `line 95` and returned as `opDate: r.op_date || ''` (`line 272`); `referral` is queried at `lines 195-214` and mapped to `whyChooseUs: rawWhyChooseUs` (`lines 222, 286`), eliminating hardcoded default choices (`AdminDashboard.tsx:4232-4247` renders `"Not specified"` when empty).
- **Documented Observations:**
  1. **Zero-Rating Post-Migration Fallback Edge Case (`lines 217-219`):** If a post-migration submission for a repeat patient somehow recorded zero `ratings` rows (`ratingsBySub[r.submission_id]` empty), it falls back to `legacyRatingsByPat[r.patient_id]` if legacy unresolved rows exist for that patient. Multiple pre-migration submissions for the same patient also share `legacyRatingsByPat` because historical records lack `submission_id`.
  2. **PostgreSQL Type Cast Consistency (`lines 164, 174, 181`):** `ratings` (`lines 135-136`) and `referral` (`line 198`) cast `ANY($1::bigint[])`, whereas `yesno_answer`, `suggestion`, and `appreciation` still use `ANY($1::int[])` against `BIGINT` IDs.
  3. **Pending Phase 2B Read Fallback:** `get-responses.js:320-357` still serves HTTP `200 FALLBACK_RESPONSES` on DB read failure (already tracked for Phase 2B in `docs/HMS_CORRECTION_PLAN.md:33`).

---

## 4. API Backward Compatibility & Auth Verification — **PASS**

Inspected [api/_lib/request.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/request.js) and all 8 refactored handlers:

| Endpoint | Helpers Used | Compat / Missing ID Behavior | Auth Verification |
|---|---|---|---|
| `api/save-questions.js` | `parseRequestBody`, `resolveHospitalIdFromDb` (`lines 23, 26`) | JSON/string/stream parsed; missing ID defaults to `1` | `requireAdminAuth(req, res, hospitalId)` intact (`line 27`) |
| `api/submit-feedback.js` | `parseRequestBody`, `resolveHospitalIdFromDb` (`lines 60, 84`) | JSON/multipart/urlencoded parsed; missing ID defaults to `1` | Public endpoint (unchanged) |
| `api/get-responses.js` | `resolveHospitalIdFromDb` (`line 41`) | Supports numeric, `apl-*`/`cmc-*`/`gov-*`, DB slug/code; default `1` | `requireAdminAuth(req, res, hospitalId)` intact (`line 42`) |
| `api/save-branding.js` | `parseRequestBody`, `resolveHospitalIdFromDb` (`lines 21-22`) | Supports FormData/JSON; missing ID defaults to `1` | `requireAdminAuth(req, res, hospitalId)` intact (`line 23`) |
| `api/get-patient.js` | `resolveHospitalIdFromDb` (`line 14`) | Fixes `parseInt('apl-8092') -> NaN` bug; adds `op_date` (`lines 23, 54`) | Public UHID lookup (unchanged) |
| `api/get-questions.js` | `resolveHospitalIdFromDb` (`line 67`) | Supports numeric, legacy slugs, DB slugs; default `1` | Public form config (unchanged) |
| `api/login-ajax.js` | `parseRequestBody`, `resolveHospitalIdFromDb` (`lines 116, 118`) | Default `0` preserved so empty `hospital_id` searches by username | DB-only bcrypt + `targetHid === hospitalId` + `system_admin` unchanged (`lines 130-313`) |
| `api/save-office-use.js` | `parseRequestBody` (`line 23`) | Supports FormData/JSON; HTTP `405` on non-POST (`line 16`) | `requireAdminAuth(req, res)` + `isSuperAdminRole` ownership check intact (`lines 19, 55-62`) |

- **Minor Input Validation Observation:** `validateHospitalId` exists in `api/_lib/request.js:85-97`, but none of the 8 endpoints invoke it; malformed non-numeric values (e.g., `?hospital_id=invalid_xyz`) silently fall back to `defaultId` (`1` or `0`), and `resolveHospitalId` (`lines 33-34`) parses leading integers such as `'99abc' -> 99` instead of rejecting invalid input with HTTP `400`. Also, invalid JSON under `Content-Type: application/json` silently yields `{}` (`request.js:178-183`).

---

## 5. Error Handling Verification — **FAIL (Sensitive DB Error Exposure)**

### A. False Success on Database Write Failures — **PASS**
- `api/save-questions.js:295-299`: returns HTTP `500` `{ success: false, ... }` (in-memory store synced only after `COMMIT` at `lines 274-280`).
- `api/save-branding.js:69-73`: returns HTTP `500` `{ success: false, ... }` (in-memory store synced only after SQL `UPDATE` at `line 53`).
- `api/submit-feedback.js:360-364`: returns HTTP `500` `{ success: false, ... }`.

### B. Frontend Success Messages Only After Real Save — **PASS (Primary Flows) / Minor Pre-existing Optimistic UI**
- **Patient Submission (`frontend_source/src/app/App.tsx:1542-1579`):** `localStorage.hms_new_submissions`, `setShowSuccess(true)`, and `toast.success(...)` execute strictly after `response.ok && resData?.success`. Failures trigger `toast.error(...)` and keep the patient on the form.
- **Admin Branding (`frontend_source/src/app/components/AdminDashboard.tsx:1244-1277`):** `localStorage` and `toast.success('Changes saved successfully')` execute only when `saved === true`; failure triggers `toast.error(...)`.
- **Admin Form Builder (`frontend_source/src/app/components/AdminDashboard.tsx:1372-1466`):** `localStorage`, state updates, and `toast.success(...)` execute only when `data && data.success`; failure triggers `toast.error(...)`.
- **Remaining Optimistic UI Outside Primary Save Handlers (Minor):** `AdminDashboard.tsx:2498` (`toast.success('Department added')`) and `AdminDashboard.tsx:2548` (`toast.success('Department removed')`) still display success before background `/api/save-questions` fetches (`lines 2517-2528`, `2567-2578`) and silently ignore non-OK responses.

### C. Sensitive Database Error Exposure — **FAIL**
Raw database exception strings (`err.message` / `error.message`) are still returned in HTTP JSON error payloads:
1. **`api/submit-feedback.js:360-364` (Public Unauthenticated Endpoint — High Priority):**
   ```js
   return res.status(500).json({
     success: false,
     message: 'Failed to submit feedback to database.',
     error: err.message || 'Database write error'
   });
   ```
   Internal PostgreSQL error messages (relation/column/constraint names, SQL states, connection/env details) are transmitted directly in the HTTP `500` response body to public clients.
2. **`api/save-questions.js:295-299`:** Returns `error: err.message || 'Database write error'` (forwarded into UI error lookup at `AdminDashboard.tsx:1387`).
3. **`api/save-branding.js:69-73`:** Returns `error: error.message || 'Database write error'` (forwarded into UI error lookup at `AdminDashboard.tsx:1255`).
4. *(Pre-existing in `api/save-office-use.js:123, 129`, `api/get-patient.js:70`, and `api/get-hospitals.js:46`; compare with `api/login-ajax.js:315-319`, which logs internally and returns only a safe generic message.)*

**Required Remediation:** Remove `error: err.message` (or replace with a safe non-sensitive code/generic message) from HTTP JSON responses in `api/submit-feedback.js:363`, `api/save-questions.js:298`, and `api/save-branding.js:72` while keeping full `console.error(...)` logging server-side.

---

## 6. Testing & Build Re-Execution Results

All checks below were freshly re-executed during this independent verification pass:

| Check / Command | Scope | Result | Details |
|---|---|---|---|
| `node --check` on `api/**/*.js` | All 14 backend & helper files | **PASS** | 14/14 syntax OK |
| Top-level `api/*.js` count | Vercel Hobby function limit (`<= 12`) | **PASS** | **9** functions |
| `node --experimental-test-module-mocks --test .../phase2a.test.mjs` | 6 suites, 14 mocked unit tests | **PASS** | **14/14 passed**, 0 failed, 0 skipped (285.25ms) |
| `npm run build` (`vite build && node sync-dist.js`) | Frontend TS/React production bundle | **PASS** | 1937 modules transformed (`4.17s`); synced `index-BTgBg7gZ.js` to `frontend/` and `public/` |
| Live PostgreSQL / Supabase integration tests | Migration execution & real SQL roundtrips | **BLOCKED** | `.env`, `DATABASE_URL`, and `DB_HOST` absent locally; live DB changes prohibited |

### Documented Test Coverage Gaps
- `api/login-ajax.js` has no automated test inside the 14-test suite (only checked statically + syntax check).
- `api/save-branding.js` HTTP `200` DB update success path (with and without `logo`) is not covered by the 14 tests (only the HTTP `500` failure path was tested).
- `api/submit-feedback.js` pre-migration fallback (`has_sub_id: false`) and `yesno_question` dynamic insertion are not covered in the 14 tests.
- Frontend React components (`App.tsx` and `AdminDashboard.tsx`) have build/bundling verification only — no automated DOM/Vitest tests verifying `toast.error` behavior on HTTP `500`.

---

## 7. Final Git Status & Unrelated-File Audit — **PASS**

`git status` & `git log -1 --oneline` confirm HEAD remains unchanged on `main` at `8fb1f09`, backup branch `backup/before-hms-corrections` is intact at `8fb1f09`, and no commits, pushes, deployments, or SQL runs occurred.

- **Modified (tracked):**
  - `api/get-patient.js`
  - `api/get-questions.js`
  - `api/get-responses.js`
  - `api/login-ajax.js`
  - `api/save-branding.js`
  - `api/save-office-use.js`
  - `api/save-questions.js`
  - `api/submit-feedback.js`
  - `database_schema.sql`
  - `frontend_source/src/app/App.tsx`
  - `frontend_source/src/app/components/AdminDashboard.tsx`
  - Synced build artifacts (`frontend/index.html`, `frontend/assets/*`, `frontend_source/dist/index.html`, `frontend_source/dist/assets/*`, `public/index.html`, `public/assets/*`)
- **Untracked:**
  - `api/_lib/request.js`
  - `database_migration_phase2a_ratings.sql`
  - `docs/` (`HMS_AUDIT_REPORT.md`, `HMS_CORRECTION_PLAN.md`, `PHASE_2A_IMPLEMENTATION_REPORT.md`, `PHASE_2A_VERIFICATION_REPORT.md`)

No unrelated source files were modified.

---

## 8. Critical Issues Before Proceeding to Phase 2B

1. **[MUST FIX BEFORE PROCEEDING — Check 5] Strip raw database `err.message` from HTTP `500` JSON responses** in [submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L360-L364), [save-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-questions.js#L295-L299), and [save-branding.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-branding.js#L69-L73) (keep detailed errors in `console.error(...)` server logs only).
2. **Next Actions (for Phase 2A sign-off or early Phase 2B):**
   - Apply the raw-error sanitization fix above and re-run tests + build.
   - During Phase 2B / staging validation with PostgreSQL credentials, run `database_migration_phase2a_ratings.sql` on staging/backup first and execute live integration tests (including `login-ajax.js`, `submit-feedback.js`, `get-responses.js`, `save-questions.js`, and `save-branding.js`).
