# HMS 2.4 – Phase 2B Implementation Report

**Date:** 2026-12-09  
**Base Commit / Backup Branch:** `8fb1f09` (`main`, backed up at `backup/before-hms-corrections`)  
**Scope:** Bundled patient PII removal, dynamic multi-hospital resolution, dynamic UHID patient lookup, dynamic question loading, and proper API read failure handling.  
**Git / Deployment / DB Status:** Uncommitted working tree changes only — **no commits, pushes, Vercel deployments, or production SQL executions performed**.  
**Vercel Serverless Route Count:** **9** top-level functions under `api/` (Hobby plan limit <= 12 preserved).

---

## 1. Files Changed

### Deleted Files (Bundled Static Patient PII & Mock Fallbacks)
- `frontend_source/src/app/real_db_data.ts` (26,675 lines; ~847 KB static patient PII + hardcoded per-hospital question/department maps)
- `api/_lib/fallback_data.js` (26,615 lines; ~841 KB duplicate static patient PII snapshot)

### Modified Backend Files (`api/`)
- [api/_lib/request.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/request.js) — Removed hardcoded `SLUG_HOSPITAL_MAP` (`apl`/`apollo`, `cmc`/`city`, `gov`/`govt`); enforced strict 32-bit positive integer parsing; queries PostgreSQL active `hospital` (`slug`, `hospital_code`, `name`) dynamically and propagates DB errors cleanly.
- [api/get-hospitals.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-hospitals.js) — Scoped query to active hospitals (`COALESCE(LOWER(TRIM(status)), 'active') = 'active'`).
- [api/get-patient.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-patient.js) — Added portal/admin JWT + hospital isolation enforcement (`401`/`403`), UHID & dynamic DB hospital validation (`400`), removed `ILIKE` wildcard matching and `OR hospital_id = 0` cross-hospital leak (`WHERE LOWER(TRIM(uhid)) = LOWER($1) AND hospital_id = $2`).
- [api/get-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-questions.js) — Removed `FALLBACK_QUESTIONS_BY_HOSPITAL`, `FALLBACK_YESNO_BY_HOSPITAL`, `FALLBACK_DEPTS_BY_HOSPITAL`, hardcoded `IN (30..35)` / `IN (40..42,1..3)`, `OR hospital_id IS NULL`, and `LIMIT 3`; added `feedback_form_id` & `hospital` branding to response; returns HTTP `400` on invalid hospital and HTTP `500` on DB error.
- [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js) — Removed `FALLBACK_RESPONSES`, `DEFAULT_HOSPITALS`, and inline `CREATE TABLE IF NOT EXISTS complaint_review` DDL; fixed `::bigint[]` casts; returns HTTP `200 []` with `averageRating: 0` on empty DB and HTTP `500` on DB error.
- [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js) — Required valid DB-resolved `hospital_id` (`400`), resolved `feedback_form_id` dynamically per hospital, removed hardcoded `qId: 30..35` / `yId: 40..42` fallback inserts, and guarded against `NaN` rating values.
- [api/save-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-questions.js) — Required valid DB-resolved `hospital_id` (`400`) and returned/cached `feedback_form_id`.
- [api/save-branding.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-branding.js) — Required valid DB-resolved `hospital_id` (`400`).
- [api/login-ajax.js](file:///c:/xampp/htdocs/HMS_V6.6/api/login-ajax.js) — Rejected explicitly supplied unrecognized `hospital_id` strings with `401` instead of silently falling back to `0`.

### Modified Frontend Files & Built Assets (`frontend_source/`, `frontend/`, `public/`)
- [frontend_source/src/app/components/HospitalSelection.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/HospitalSelection.tsx) — Removed hardcoded 3-hospital array fallback and `1`/`2`/`3` code map; uses DB `hospitalCode`/`slug`/`id`; renders empty state and Retry error UI cleanly.
- [frontend_source/src/app/App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx) — Removed `real_db_data` import, hardcoded `resolveHospital()` (`1`/`2`/`3`), hardcoded Apollo/City/Govt branding strings, hardcoded `feedback_form_id: 1`, and hardcoded rating/yesno key defaults; dynamically resolves hospitals via `/api/get-hospitals`, forwards portal/admin JWT + handles snake_case/camelCase in `handleUhidBlur`, displays `questionsError` retry banner on load failure.
- [frontend_source/src/app/components/AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx) — Removed `real_db_data` import, `DEFAULT_HOSPITAL_BRANDING`, UHID prefix guessing (`APL`/`CMC`/`GH`), and `apl-8092`/`cmc-4719`/`gov-3185` checks; distinguishes legitimate empty `data: []` (`200`) from failed `/api/get-responses` (`apiError` banner + Retry); surfaces errors if `/api/get-questions` fails.
- [frontend_source/src/services/export.service.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/export.service.ts) & [frontend_source/src/services/printService.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/printService.ts) — Replaced `'Apollo Healthcare Center'` default parameter fallback with generic `'Healthcare Center'`.
- Rebuilt production assets via `npm run build` (`frontend_source/dist/*`, `frontend/*`, `public/*` -> `index-CUPUU_rh.js`).

### Created Documentation
- `docs/PHASE_2B_IMPLEMENTATION_REPORT.md` — This report.

---

## 2. Patient PII Removal & Verification

- **Identified PII:** Both `frontend_source/src/app/real_db_data.ts` and `api/_lib/fallback_data.js` contained 26,600+ lines of patient names (`Elango Krishnan`, `Anand Menon`, etc.), UHIDs (`ABCH0100001`, etc.), phone numbers, email addresses, and street addresses (~847 KB frontend + ~841 KB backend).
- **Removed:** Deleted both files and removed all imports/usages in `App.tsx`, `AdminDashboard.tsx`, and `api/get-responses.js`. Patient feedback records now load exclusively via authenticated `/api/get-responses` queries against PostgreSQL.
- **Bundle & Asset Verification:**
  - Production JS bundle size dropped from **1,316.76 kB** (`index-Ct88MJ_h.js`) to **739.97 kB** (`index-CUPUU_rh.js`) — a **576.79 kB** reduction.
  - `Select-String` scans across `api/`, `frontend_source/src/`, `public/assets/*.js`, and `frontend/assets/*.js` returned **0 matches** for `REAL_DB_RESPONSES`, `FALLBACK_RESPONSES`, and sampled PII strings (`Elango Krishnan`, `Anand Menon`, `ABCH0100001`, `9341316475`).

---

## 3. Hardcoded Hospital Assumptions Removed

- Replaced all `1`/`2`/`3`, `apl-8092`, `cmc-4719`, `gov-3185`, `Apollo Healthcare Center`, `City Medical Centre`, and `Government Hospital` runtime assumptions across backend (`api/_lib/request.js`, `get-responses.js`, `get-hospitals.js`) and frontend (`HospitalSelection.tsx`, `App.tsx`, `AdminDashboard.tsx`, `export.service.ts`, `printService.ts`).
- `HospitalSelection.tsx` and `App.tsx` now resolve hospital IDs, `hospitalCode`, `slug`, `name`, `address`, `contactNumber`, `email`, and `logo` dynamically from `/api/get-hospitals` so adding Hospital #4+ in PostgreSQL requires zero frontend code edits.
- `AdminDashboard.tsx` scopes responses by `hospital_id` without guessing from UHID prefixes (`APL`/`ABC`/`CMC`/`GH`/`GOV`).

---

## 4. Dynamic Patient Lookup Changes

- **`api/get-patient.js`:**
  - Enforces valid `hms_portal_token` or `hms_admin_token` JWT (`scope: 'portal' | 'admin'`, `401` when missing) and blocks cross-hospital reads unless `SUPER_ADMIN` (`403`).
  - Resolves numeric and non-numeric DB `hospital_id` / `slug` / `hospital_code` identifiers via `resolveHospitalIdFromDb`, returning `400` if missing/invalid.
  - Validates UHID (`1..50` chars, `400` if invalid) and queries `WHERE LOWER(TRIM(uhid)) = LOWER($1) AND hospital_id = $2` (preventing `%`/`_` wildcard `ILIKE` matching and removing `OR hospital_id = 0`).
- **`frontend_source/src/app/App.tsx` (`handleUhidBlur`):**
  - Sends active hospital ID with `credentials: 'include'` and `Authorization: Bearer ...` header, and maps both `snake_case` (`first_name`, `mobile_number`, `pincode`, etc.) and `camelCase` API response fields.

---

## 5. Dynamic Question Loading Changes

- **`api/get-questions.js`:** Removed all static fallback maps (`FALLBACK_QUESTIONS_BY_HOSPITAL`, `FALLBACK_YESNO_BY_HOSPITAL`, `FALLBACK_DEPTS_BY_HOSPITAL`), cross-hospital IDs (`30..35`, `40..42`, `1..3`), `OR hospital_id IS NULL`, and `LIMIT 3` cap. Queries `feedback_form` + `feedback_form_rating_question` / `feedback_form_yesno_question` (or active `hospital_id`-scoped `rating_question` / `yesno_question` ordered by `display_order` / PK) plus `department` (`is_active = true`), preserving English/Tamil labels, active status, `describe_issue_trigger`, `rating_grade`, ordering, and `feedback_form_id`.
- **`api/submit-feedback.js` & `api/save-questions.js`:** Removed hardcoded `qId: 30..35` & `yId: 40..42` fallback inserts; `submit-feedback.js` resolves `feedback_form_id` from DB when omitted and attaches `rating_overall` dynamically to active DB rating questions if `rating_q_*` keys weren't sent.
- **`App.tsx` & `AdminDashboard.tsx`:** Removed `REAL_DB_QUESTIONS*` / `REAL_DB_YESNO*` / `REAL_DB_DEPARTMENTS*` fallbacks, fixed `data.data` loading so `0` configured questions are respected as empty instead of treated as errors, and forwarded DB `feedback_form_id` on submission.

---

## 6. API Error-Handling Changes

- **`api/get-questions.js` & `api/get-responses.js`:** Eliminated HTTP `200` fake fallback payloads on DB exceptions. Errors are logged via `console.error(...)` server-side and return HTTP `500` `{ success: false, message }` (`400` on invalid/missing `hospital_id`). Valid queries with zero records return HTTP `200` `{ success: true, data: [] }` (with `0` KPIs instead of `4.5`).
- **`HospitalSelection.tsx`, `App.tsx`, `AdminDashboard.tsx`:** Added visible error states (`Retry` banners / `toast.error`) when `get-hospitals`, `get-questions`, or `get-responses` fails, clearly separating API failures from legitimate empty DB states.

---

## 7. Tests Executed & Results

1. **Syntax Verification (`node --check` on all 13 `api/**/*.js` files):** **PASS (13/13)**.
2. **Vercel Serverless Function Count (`api/*.js`):** **PASS (9 routes <= 12)**.
3. **Mocked Unit & Handler Tests (`node --experimental-test-module-mocks --test`):** **PASS (16/16 passed, 0 failed, 0 skipped, `278.53ms`)** across 6 suites covering `request.js`, `save-questions.js`, `save-branding.js`, `submit-feedback.js` (dynamic `formId`, `submission_id`, `op_date`, `referral`, `500` rollback), `get-responses.js` (`submission_id` isolation, empty state `0` KPIs, HTTP `500`), `get-patient.js` (401/403/400, non-numeric slug, exact UHID SQL), `get-questions.js` (dynamic DB questions, zero cross-hospital IDs/caps, `500`), `get-hospitals.js` (`500`), and `save-office-use.js` (`405`).
4. **Frontend Production Build (`npm run build` / `vite build && node sync-dist.js`):** **PASS** (1,936 modules transformed in `3.96s`; output `index-CUPUU_rh.js` synced to `frontend/` and `public/`).
5. **Hardcoded ID, Hardcoded Question ID, and Built Asset PII Scans:** **PASS (0 matches)** across `api/`, `frontend_source/src/`, `public/assets/*.js`, and `frontend/assets/*.js`. *(Only unused multipart `formData.append('rating_reception'/'rating_admission')` lines remain harmlessly in `App.tsx`, while submitted JSON uses dynamic `rating_q_*` keys.)*

---

## 8. Remaining Risks & Blocked Tests

- **Blocked Tests:** **Live PostgreSQL / Supabase integration tests** remain **BLOCKED** locally because `.env`, `DATABASE_URL`, and `DB_HOST` are absent and production database modifications are prohibited.
- **Database Schema Note (From Phase 2A/2B):** Repeat visits by the same UHID still update `patient.op_date` and replace `referral` rows by `patient_id` unless future schema migrations add `submission_id` to `referral` and visit-level OP/IP dates on `feedback_submission` (left unchanged per rule not to modify DB schema unrequested). Also `database_migration_phase2a_ratings.sql` must still be reviewed and executed on Supabase before new `ratings.submission_id` rows populate in production.
- **Client `localStorage` Caches:** Browser `localStorage` keys (`hms_questions_hospital_*`, `hms_branding_hospital_*`, `hms_new_submissions`) are cleared per session/hospital actions or updated on save; removing leftover browser-only cache fallbacks cleanly if desired is straightforward in later consolidation.
- **Standalone TS Check / UI DOM Tests:** Vite build compiles cleanly; standalone `tsc --noEmit` (where `App.tsx` still retains legacy `// @ts-nocheck`) and automated browser DOM tests await Phase 2C/2D cleanup.

---

## 9. Final Git Status

- **Branch & HEAD:** `main` @ `8fb1f09` (backup branch `backup/before-hms-corrections` intact at `8fb1f09`).
- **Deleted:** `api/_lib/fallback_data.js`, `frontend_source/src/app/real_db_data.ts`, and replaced build asset hashes (`index-BFPCIgv3.js`, `index-DFpX5M5P.css` in `dist/`, `frontend/`, `public/`).
- **Modified (tracked):** `api/get-hospitals.js`, `api/get-patient.js`, `api/get-questions.js`, `api/get-responses.js`, `api/login-ajax.js`, `api/save-branding.js`, `api/save-office-use.js`, `api/save-questions.js`, `api/submit-feedback.js`, `database_schema.sql`, `frontend_source/src/app/App.tsx`, `frontend_source/src/app/components/AdminDashboard.tsx`, `frontend_source/src/app/components/HospitalSelection.tsx`, `frontend_source/src/services/export.service.ts`, `frontend_source/src/services/printService.ts`, and rebuilt `index.html` files.
- **Untracked:** `api/_lib/request.js`, `database_migration_phase2a_ratings.sql`, `docs/` reports (including `docs/PHASE_2B_IMPLEMENTATION_REPORT.md`), and fresh build assets (`index-CUPUU_rh.js`, `index-_1GAFhNX.css`).
- **No `git commit`, `git push`, Vercel deployment, or live SQL execution occurred.**
