# HMS 2.4 – Phase 2A Implementation Report

**Date:** 2026-12-09  
**Base Commit / Backup Branch:** `8fb1f09585826c7ed46f5222f4029e5c92a8cb93` (`backup/before-hms-corrections`)  
**Scope:** Critical database, backend request helper, migration preparation, feedback field verification (`why_choose_us`, `op_date`), and failure-handling corrections.  
**Git Status:** Uncommitted (no commits or pushes performed).  
**Vercel Serverless Route Count:** **9** top-level routes under `api/` (shared helpers placed in `api/_lib/`, preserving Hobby plan <= 12 function limit).

---

## 1. Files Changed

### Created Files
- `api/_lib/request.js` — Centralized request body parsing and hospital ID resolution/validation helpers (`_lib` excluded from Vercel route count).
- `database_migration_phase2a_ratings.sql` — Safe, idempotent migration script adding nullable `ratings.submission_id`, foreign key `fk_ratings_submission`, and index `idx_ratings_submission_id` (**not executed against any live DB**).
- `docs/PHASE_2A_IMPLEMENTATION_REPORT.md` — This implementation report.

### Modified Backend & Database Schema Files
- `api/save-questions.js` — Fixed broken fallback `INSERT INTO rating_question` SQL, wired `api/_lib/request.js`, moved in-memory `SAVED_QUESTIONS_BY_HOSPITAL` sync after `COMMIT`, and replaced fake HTTP `200` error fallback with HTTP `500` structured JSON error response.
- `api/submit-feedback.js` — Wired `api/_lib/request.js`, added `patient.op_date` persistence on insert/conflict update, added `ratings.submission_id` write support (with `information_schema.columns` pre-migration guard), added `why_choose_us` -> `referral` table persistence, changed non-POST response to HTTP `405`, and replaced HTTP `200 fallback: true` error handler with HTTP `500` structured JSON error response.
- `api/get-responses.js` — Wired `resolveHospitalIdFromDb`, selected `p.op_date` (`opDate`), updated `ratings` retrieval to query and group by `submission_id` (falling back to `patient_id` only for legacy unresolved rows where `submission_id IS NULL`), and replaced hardcoded `whyChooseUs` labels with `referral` table lookup.
- `api/save-branding.js` — Wired `api/_lib/request.js`, moved `SAVED_BRANDING_BY_HOSPITAL` update after DB `UPDATE` succeeds, and replaced fake HTTP `200` error catches with HTTP `500` structured JSON error response.
- `api/get-patient.js` — Replaced inline `parseInt` hospital lookup with `resolveHospitalIdFromDb` and added `op_date` to patient selection/response payload.
- `api/get-questions.js` — Replaced duplicate `resolveHospitalId` helper with `resolveHospitalIdFromDb`.
- `api/login-ajax.js` — Replaced duplicate `resolveHospitalId` and inline JSON body parsing with `resolveHospitalIdFromDb(..., 0)` and `parseRequestBody`.
- `api/save-office-use.js` — Replaced duplicate `parseMultipart` and inline request stream parsing with `parseRequestBody`; returned HTTP `405` on non-POST.
- `database_schema.sql` — Added nullable `submission_id BIGINT` column to `public.ratings` table definition so canonical schema matches the Phase 2A migration.

### Modified Frontend Source & Rebuilt Bundles
- `frontend_source/src/app/App.tsx` — Added local `YYYY-MM-DD` date formatting (`op_date`, `admission_date`, `discharge_date`), aligned `whyChooseUs` labels locally, enforced strict HTTP OK + `resData.success` verification before showing `showSuccess(true)` or caching to `localStorage.hms_new_submissions`, and added `toast.error` handling on failure.
- `frontend_source/src/app/components/AdminDashboard.tsx` — Updated `handleSaveBranding` and `handleSaveQuestions` to require server `response.ok && data.success` before calling `toast.success` or syncing custom state, surfacing `toast.error` on server failure; removed hardcoded 3-badge `whyChooseUs` fallback on empty selection (rendering `Not specified`).
- `frontend_source/dist/*`, `frontend/*`, `public/*` — Regenerated via `npm run build` (`vite build && node sync-dist.js`).

---

## 2. SQL Bugs Fixed

1. **`api/save-questions.js` Fallback `rating_question` INSERT Mismatch**
   - **Previous broken query:**
     ```sql
     INSERT INTO rating_question (question_id, question_tag, question_text_en, question_text_ta, active, rating_grade, hospital_id, status)
     VALUES ($1, $2, $3, 1, $4, $5, 'Active')
     ```
     - Listed **8 columns** (`question_id`, `question_tag`, `question_text_en`, `question_text_ta`, `active`, `rating_grade`, `hospital_id`, `status`) but only **7 value expressions**, passing **6 parameters** `[numId, category, label, tamilLabel, ratingGrade, hospitalId]`.
     - Literal `1` landed in `question_text_ta`, `tamilLabel` (`$4`) landed in `active`, `ratingGrade` (`$5`) landed in `rating_grade`, `'Active'` landed in `hospital_id` (an `INTEGER` column), `status` was missing a value, and parameter `$6` (`hospitalId`) was unbound.
   - **Corrected SQL:**
     ```sql
     INSERT INTO rating_question (question_id, question_tag, question_text_en, question_text_ta, active, rating_grade, hospital_id, status)
     VALUES ($1, $2, $3, $4, 1, $5, $6, 'Active')
     RETURNING question_id
     ```
     - Bound parameters: `[$1: numId (INT), $2: question_tag (VARCHAR), $3: question_text_en (VARCHAR), $4: question_text_ta (TEXT), 1: active (SMALLINT), $5: rating_grade (VARCHAR), $6: hospital_id (INT), 'Active': status (VARCHAR)]`.
2. **`api/submit-feedback.js` & `api/get-responses.js` Missing Fields and Grouping**
   - Added `op_date` column write on `patient` insert and `ON CONFLICT` update, and added `p.op_date` read in `get-responses.js`.
   - Added `why_choose_us` normalization and `referral` persistence (`DELETE FROM referral WHERE patient_id = $1` + `INSERT INTO referral`) when referral sources are supplied, and retrieved actual `referral` rows in `get-responses.js`.
   - Updated `ratings` insert/select/grouping to carry `submission_id` (`::bigint[]` filtering in `get-responses.js`) while remaining compatible with pre-migration schemas via `information_schema.columns` check.

---

## 3. Helper Functions Created

Created `api/_lib/request.js`:
- `resolveHospitalId(rawId, defaultId = 1)` — Deterministic synchronous mapping for numeric IDs, legacy slugs/codes (`apl`/`apollo` -> `1`, `cmc`/`city` -> `2`, `gov`/`govt` -> `3`), and configurable fallback default (`1` for public/admin endpoints, `0` for `login-ajax.js`).
- `resolveHospitalIdFromDb(queryFn, rawId, defaultId = 1)` — Resolves positive numeric IDs directly, otherwise queries `hospital` by `slug`, `hospital_code`, or `name`, and falls back safely to `resolveHospitalId` if unavailable or unmatched.
- `validateHospitalId(rawId)` — Validates that a supplied hospital identifier resolves to a positive integer (`{ valid, hospitalId, error }`).
- `parseMultipart(buffer, boundary)` — UTF-8 multipart form-data parser with CRLF boundary trimming.
- `parseRequestBody(req)` — Unified body parser supporting pre-parsed `req.body` objects, raw JSON strings/streams, `application/x-www-form-urlencoded`, and `multipart/form-data` (including quoted boundary parameters).

---

## 4. Database Migration Prepared

Prepared `database_migration_phase2a_ratings.sql` (**not executed against any live database**):
- Adds `submission_id BIGINT NULL` to `public.ratings` (`ADD COLUMN IF NOT EXISTS`).
- Adds foreign key constraint `fk_ratings_submission` referencing `public.feedback_submission (submission_id)` with `ON DELETE SET NULL` and `ON UPDATE CASCADE` (guarded via `pg_constraint` existence check).
- Adds B-tree index `idx_ratings_submission_id` on `public.ratings (submission_id)` for fast per-submission lookups.
- Includes a commented read-only diagnostic query (`WHERE submission_id IS NULL`) to inspect legacy unresolved rows before any future manual cleanup.

---

## 5. Data Preservation Measures

- **No historical ratings modified or deleted:** `database_migration_phase2a_ratings.sql` leaves all existing `ratings` rows untouched (`submission_id IS NULL`) rather than guessing submission links from `patient_id` or timestamps on repeat visits.
- **Submission-scoped grouping with safe legacy fallback:** `api/get-responses.js` groups `ratings` by `submission_id` whenever non-null, and falls back to `patient_id` matching **only** for unresolved rows with `submission_id IS NULL`. Repeat visits with populated `submission_id` never mix ratings with prior visits.
- **Pre-migration runtime safety:** Both `api/submit-feedback.js` and `api/get-responses.js` check `information_schema.columns` for `ratings.submission_id` so application requests do not crash before the migration SQL is applied on Supabase/PostgreSQL.
- **No accidental wipe of optional fields:** When `why_choose_us` is omitted/empty on submission, `api/submit-feedback.js` skips `referral` modification instead of failing or wiping existing rows; empty `op_date` is stored cleanly as `NULL`.
- **No live database execution:** Neither `database_migration_phase2a_ratings.sql` nor `database_migration_cleanup.sql` was run against production.

---

## 6. Tests Executed

1. **Syntax verification (`node --check`):** Checked all 14 JavaScript files across `api/` and `api/_lib/`.
2. **Serverless route count check:** Counted top-level `api/*.js` files (`9 <= 12`).
3. **Mocked backend unit & handler test suite (`node --experimental-test-module-mocks --test`):** Executed 14 automated unit tests across 6 suites using mocked `api/_lib/db.js` (`pg` pool/client) and signed HS256 admin JWTs.
4. **Frontend production build & asset sync (`npm run build`):** Executed `vite build && node sync-dist.js` inside `frontend_source/`.
5. **Local DB environment check:** Checked `.env`, `DATABASE_URL`, and `DB_HOST` availability.

---

## 7. Tests Passed

- **`node --check` on all `api/**/*.js` files (14/14):** PASSED.
- **Vercel Hobby function count (`api/*.js` = 9):** PASSED (`<= 12`).
- **Mocked backend unit suite (`node --experimental-test-module-mocks --test`, 14/14 passed, 0 failed, 0 skipped):**
  - `api/_lib/request.js`: legacy slug resolution, DB-backed slug lookup + fallback, strict `validateHospitalId`, JSON/URL-encoded/multipart body parsing (4/4 PASSED).
  - `api/save-questions.js`: 8-column fallback `INSERT` placeholder/parameter order verification (`$1,$2,$3,$4,1,$5,$6,'Active'`), plus HTTP `500` + `ROLLBACK` + zero cache pollution on DB failure (2/2 PASSED).
  - `api/save-branding.js`: HTTP `500` structured error return on DB failure (1/1 PASSED).
  - `api/submit-feedback.js`: `op_date` + `ratings.submission_id` + `why_choose_us` persistence into `referral`, optional empty fields handling, and HTTP `500` + `ROLLBACK` on DB failure (3/3 PASSED).
  - `api/get-responses.js`: repeat-visit `submission_id` isolation without mixing ratings + `opDate` + `referral` lookup, and pre-migration (`submission_id` absent) graceful fallback (2/2 PASSED).
  - Smoke tests for refactored consumers (`get-patient`, `get-questions`, `save-office-use`) (2/2 PASSED).
- **`npm run build` (`vite build && node sync-dist.js`):** PASSED (`1937 modules transformed`, built `dist/assets/index-BTgBg7gZ.js` and synced to `frontend/` and `public/`).

---

## 8. Tests Blocked

- **Live PostgreSQL / Supabase integration tests:** **BLOCKED**
  - **Reason:** Local environment has no `.env` file (`env_exists: False`), no `DATABASE_URL` (`DATABASE_URL_set: False`), and no `DB_HOST` (`DB_HOST_set: False`), and Phase 2A rules prohibit modifying the production database directly.
  - **Unverified against live DB:**
    - Actual SQL execution of `database_migration_phase2a_ratings.sql` (`ALTER TABLE`, `fk_ratings_submission`, `idx_ratings_submission_id`).
    - End-to-end PostgreSQL roundtrip for `save-questions.js`, `submit-feedback.js`, `get-responses.js`, `save-branding.js`, and `get-patient.js`.
- **Live browser / UI interactive error-toast verification:** **NOT RUN** (no running Vercel/API server + database available locally; frontend TypeScript/Vite compilation and dist sync verified).

---

## 9. Remaining Risks

1. **Unmigrated production DB until SQL runs:** Until `database_migration_phase2a_ratings.sql` is manually reviewed and executed in Supabase SQL Editor, new ratings fall back to the pre-migration schema without `submission_id`, meaning repeat visits for the same patient continue sharing `patient_id` linkage in `ratings` until migrated.
2. **Legacy unresolved `ratings` rows (`submission_id IS NULL`):** Historical ratings submitted before Phase 2A remain unlinked to a specific `submission_id`. If a patient had multiple pre-migration visits, `get-responses.js` will still display all unresolved `submission_id IS NULL` ratings for that `patient_id` on pre-migration submissions without `submission_id` rows.
3. **`referral` table lacks `submission_id`:** Per the current database schema (`database_schema.sql`), `referral` references only `patient_id`. Updating `why_choose_us` on a repeat visit for the same `uhid`/`patient_id` replaces that patient's `referral` rows (`DELETE` + `INSERT` by `patient_id`) rather than tracking referral sources per visit.
4. **Vercel production deployment environment variables:** Because endpoints now intentionally return HTTP `500` instead of silent HTTP `200` fallbacks when PostgreSQL fails, any missing `DATABASE_URL` / `DB_*` or schema drift in Vercel will immediately surface as user-visible submission/save errors rather than silent data loss.
5. **Inline department quick-add/remove handlers in `AdminDashboard.tsx`:** Outside `handleSaveBranding` and `handleSaveQuestions`, the quick department add/delete buttons (lines ~2505–2585) still emit optimistic toasts locally if background persistence fails.
