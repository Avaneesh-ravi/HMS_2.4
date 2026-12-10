# HMS 2.4 — Phase 2B Correction Pass Report

**Date:** 2026-12-09  
**Base Commit:** `8fb1f09` (`Remove unnecessary archive, scratch, and screenshots directories and update documentation`)  
**Backup Branch:** `backup/before-hms-corrections` (`8fb1f09`)  
**Scope:** Corrections ONLY for the HOLD findings identified in `docs/PHASE_2B_VERIFICATION_REPORT.md`.  

> **Confirmation:** No SQL migrations were executed against any live database, and no `git commit`, `git push`, or deployment occurred.

---

## 1. Files Changed During This Correction Pass

### Modified Source & Configuration Files
- `api/_lib/request.js` — Updated `resolveHospitalIdFromDb(queryFn, rawId, defaultId = null)` so both numeric and non-numeric hospital identifiers verify active existence against PostgreSQL `hospital` (`COALESCE(LOWER(TRIM(status)), 'active') = 'active'`).
- `api/login-ajax.js` — Added active hospital database verification (`COALESCE(LOWER(TRIM(status)), 'active') = 'active'`) during `hospital_admin` login even when `hospital_id` is omitted from the request body, returning HTTP `401` if the admin's hospital is inactive or missing.
- `frontend_source/src/app/App.tsx` —
  - Replaced global `hms_saved_departments` synchronization with hospital-scoped `hms_departments_hospital_${resolved.id}` storage.
  - Removed unused dead `handleHospitalSelect` handler.
  - Removed `hasCustomConfig` / `hasCustomBranding` / `data.is_custom` gating in `tryFetchQuestions` so authoritative `/api/get-questions` DB responses override stale local defaults after serverless cold starts.
  - Updated `handleUhidBlur` to explicitly handle HTTP `401` and `403` (clearing `hms_portal_token`, `hms_auth_hospital_*`, and `selected_hospital_id`, logging out on `401`, showing a bilingual EN/TA expiration toast, and returning to `HospitalSelection`) as well as non-OK/network failures.
- `frontend_source/src/app/components/AdminDashboard.tsx` —
  - Isolated local Form Builder drafts (`hms_draft_*_hospital_${hid}`) from persisted database configuration (`hms_*_hospital_${hid}`), removing unscoped `hms_saved_departments` / `hms_saved_*` writes and `hasCustomConfig` / `data.is_custom` gating.
  - Added loading indicators in Overview (`Recent Activity`) and the Feedback Responses table (`isLoadingResponses ? ...`) so loading states do not flash empty-state copy.
- `frontend_source/package.json` & `frontend_source/package-lock.json` — Added `typescript` (`7.0.2`) as a `devDependencies` package without upgrading unrelated dependencies.

### New Configuration & Rebuilt Static Assets
- `frontend_source/tsconfig.json` — Added TypeScript project configuration matching `vite.config.ts` (`@/* -> ./src/*`, `react-jsx`, `noEmit: true`, `include: ["src"]`).
- `frontend_source/dist/`, `frontend/`, `public/` — Updated compiled bundles (`index-DxTaYT3q.js`, `index-_1GAFhNX.css`, `index.html`) via `npm run build` (`vite build && node sync-dist.js`).

*(Note: Verification test suite extended in temporary scratch test file outside the repository workspace at `C:/Users/Avaneesh R/.gemini/antigravity/brain/bc971c67-ef2f-430e-9bdb-d55411fa02a4/scratch/phase2a.test.mjs`.)*

---

## 2. Verification Findings & Implemented Corrections

| Task | Audit Finding (HOLD Cause) | Correction Implemented | Verification Status |
| :--- | :--- | :--- | :--- |
| **Task 1 (CRITICAL)** | `resolveHospitalIdFromDb` returned numeric hospital IDs immediately without querying PostgreSQL `hospital`, allowing inactive or nonexistent numeric IDs to bypass active-status validation; `login-ajax.js` also skipped active hospital status verification when `hospital_id` was omitted. | Updated `resolveHospitalIdFromDb` in `api/_lib/request.js` so numeric `hospital_id` inputs also query `SELECT hospital_id FROM hospital WHERE hospital_id = $1 AND COALESCE(LOWER(TRIM(status)), 'active') = 'active' LIMIT 1` and return `defaultId` (`null`) when inactive/missing. Added matching active `hospital` lookup to `api/login-ajax.js` before issuing admin/portal tokens (`401` on inactive hospital). | **PASS** (mocked unit tests across `request.js`, `get-questions.js`, `submit-feedback.js`, `get-responses.js`, `get-patient.js`, `save-questions.js`, `save-branding.js`, `login-ajax.js`) |
| **Task 2** | `hms_saved_departments` used an unscoped global `localStorage` key across `App.tsx` and `AdminDashboard.tsx`, allowing departments from one hospital to leak into another. | Removed `hms_saved_departments` from `App.tsx` and `AdminDashboard.tsx`; scoped persisted departments to `hms_departments_hospital_${hid}` and Form Builder drafts to `hms_draft_*_hospital_${hid}` (`localStorage.removeItem` cleanup for legacy `hms_has_custom_config_hospital_${hid}`). Zero global `hms_saved_departments` references remain. | **PASS** (source scan & Vite production build) |
| **Task 3** | `handleHospitalSelect` in `App.tsx` had duplicate/stale logic and needed audit for dead-code vs active wiring. | Confirmed zero callers existed in `App.tsx` or child components; removed the dead 127-line function cleanly while preserving hospital selection, login, and navigation. | **PASS** (source scan & Vite production build) |
| **Task 4** | Serverless cold starts cleared `SAVED_QUESTIONS_BY_HOSPITAL`, causing `data.is_custom` / `hasCustomConfig` checks to retain stale browser defaults over authoritative PostgreSQL configuration. | Removed `hasCustomConfig` / `hasCustomBranding` / `data.is_custom` gating in `App.tsx` and `AdminDashboard.tsx`. Successful `/api/get-questions` DB responses always take precedence; local edits write only `hms_draft_*` keys until saved; failed fetches preserve explicit error state without substituting invented fallback questions. | **PASS** (cold-start unit test + source assertions) |
| **Task 5** | `handleUhidBlur` in `App.tsx` did not explicitly handle HTTP `401`/`403` token expiration/mismatch errors from `api/get-patient.js`. | Updated `handleUhidBlur` to check `res.status === 401 || res.status === 403`, clear `hms_portal_token`, `hms_auth_hospital_*`, and `selected_hospital_id`, reset session auth on `401`, display bilingual EN/TA re-authentication message, and return to `HospitalSelection`. Non-OK HTTP errors and network failures are surfaced cleanly. | **PASS** (API `401`/`403` tests + frontend check + Vite build) |
| **Task 6** | `AdminDashboard.tsx` showed empty-state text while `isLoadingResponses` was `true`. | Added explicit `isLoadingResponses ? ...` loading spinner states in Overview (`Recent Activity`) and the Feedback Responses table (`Loading feedback responses...`), keeping empty-state and retry/error UI distinct once loading completes. | **PASS** (source verification + `tsc` + Vite build) |
| **Task 7** | TypeScript CLI (`tsc`) was missing from `frontend_source/package.json` and no `tsconfig.json` existed. | Added `typescript` (`7.0.2`) devDependency to `frontend_source/package.json` without upgrading other packages, created `frontend_source/tsconfig.json`, and ran `.\frontend_source\node_modules\.bin\tsc.cmd -p frontend_source/tsconfig.json --noEmit`. | **PARTIAL / DOCUMENTED** (0 errors in application code; 18 pre-existing syntax errors in non-code pasted prompt file `frontend_source/src/imports/pasted_text/patient-location-search.tsx`, plus pre-existing `// @ts-nocheck` at line 1 of `App.tsx`) |

---

## 3. Verification Commands & Observed Results

### 3.1 API JavaScript Syntax & Vercel Function Limit
- **Command:** `$files = Get-ChildItem -Path api -Recurse -Filter *.js; foreach ($f in $files) { node --check $f.FullName; if ($LASTEXITCODE -ne 0) { exit 1 } }; $topLevel = (Get-ChildItem -Path api -Filter *.js).Count`
- **Result:** **PASS**
  - `SYNTAX_OK: 13 files checked`
  - `TOP_LEVEL_API_COUNT: 9` (within Vercel Hobby limit of `<= 12`)

### 3.2 Automated Backend & Isolation Unit Tests (Mocked PostgreSQL Pool)
- **Command:** `node --experimental-test-module-mocks --test "C:\Users\Avaneesh R\.gemini\antigravity\brain\bc971c67-ef2f-430e-9bdb-d55411fa02a4\scratch\phase2a.test.mjs"`
- **Result:** **PASS (Mocked DB)**
  - `suites`: `7`
  - `tests`: `21`
  - `pass`: `21`
  - `fail`: `0`
  - `skipped`: `0`
  - Includes coverage for: `resolveHospitalId` & active/inactive numeric/slug validation in `resolveHospitalIdFromDb`; inactive hospital rejection (`400`/`401`) across all 8 modified API handlers; `login-ajax.js` inactive hospital check when `hospital_id` is omitted; `save-questions.js` 8-column fallback INSERT & rollback; `save-branding.js` / `submit-feedback.js` safe HTTP 500 error handling; `get-responses.js` `submission_id` grouping & legacy fallback; `get-questions.js` cold-start DB retrieval preserving EN/TA labels, ratingMode, cardColor, `describeIssueTrigger`, ordering, and `500` on DB error; `get-patient.js` expired token (`401`) & cross-hospital (`403`); and source checks on `App.tsx` & `AdminDashboard.tsx`.

### 3.3 TypeScript Compiler Check
- **Command:** `& ".\frontend_source\node_modules\.bin\tsc.cmd" -p frontend_source/tsconfig.json --noEmit`
- **Result:** **Exited with code 1 due strictly to 1 pre-existing unrelated file (0 errors in modified application files)**
  - **Pre-existing non-Phase-2B errors (untouched):** 18 syntax errors (`TS1434`, `TS1003`, `TS1005`, `TS1435`, `TS1185`) in `frontend_source/src/imports/pasted_text/patient-location-search.tsx` lines 1–6 (a plain-English instruction prompt file saved with a `.tsx` extension prior to audit).
  - **Pre-existing annotation note:** `frontend_source/src/app/App.tsx` line 1 contains `// @ts-nocheck` (unchanged from original codebase).
  - **Application `.ts` / `.tsx` files (`AdminDashboard.tsx`, `HospitalSelection.tsx`, `types/`, `services/`, etc.):** `0` errors reported.

### 3.4 Frontend Production Build & Sync
- **Command:** `npm run build` (`vite build && node sync-dist.js`)
- **Result:** **PASS**
  - Transformed `1936 modules` in `4.14s`
  - Built `dist/index.html` (`6.29 kB`), `dist/assets/index-_1GAFhNX.css` (`158.44 kB`), `dist/assets/index-DxTaYT3q.js` (`741.68 kB`)
  - Synced fresh assets cleanly to `frontend/assets`, `public/assets`, `frontend/index.html`, and `public/index.html`.

### 3.5 Built Asset PII & Hardcoded Identifier Scan
- **Command:** PowerShell `Select-String` across `frontend_source/dist/assets/*.js`, `frontend/assets/*.js`, `public/assets/*.js` (`3` files) and all `.ts`/`.tsx`/`.js` files under `frontend_source/src` & `api`.
- **Result:** **PASS**
  - `ASSET_SCAN_FILES: 3; HITS: 0` (no bundled patient names or hardcoded hospital/dataset identifiers)
  - `SRC_PATTERN_HITS: 0` for `apl-8092|cmc-4719|gov-3185|hms_saved_departments|handleHospitalSelect`

### 3.6 Live Database & End-to-End Browser Verification
- **Result:** **BLOCKED**
  - Local `.env` and PostgreSQL credentials (`DATABASE_URL` / `DB_HOST`) are absent in the sandboxed workspace, so live queries against PostgreSQL `hospital`, `rating_question`, `yesno_question`, `feedback_submission`, `ratings`, and live multi-hospital browser sessions could not be executed here.

---

## 4. Remaining Risks

1. **Live PostgreSQL Schema Verification (BLOCKED locally):** Unit tests run against a mocked DB pool (`node:test` module mock). Production/staging DB verification must confirm `hospital.status` values (`'Active'`), `rating_question` columns, and `ratings.submission_id` migration status before cutover.
2. **Pre-existing `// @ts-nocheck` & Pasted Text File:** `App.tsx` retains `// @ts-nocheck` at line 1 and `frontend_source/src/imports/pasted_text/patient-location-search.tsx` triggers `tsc` syntax failures unless excluded or removed in a cleanup phase.
3. **Browser-Saved `localStorage` Legacy Drafts:** While stale `hms_saved_departments` is ignored, clearing browser storage or logging in cleanly ensures any older `hms_*` keys do not linger on shared clinic tablets.

---

## 5. Final Git Status

Command executed: `git status -s` on branch `main` (`8fb1f09`, backup branch `backup/before-hms-corrections`):

```text
 D api/_lib/fallback_data.js
 M api/get-hospitals.js
 M api/get-patient.js
 M api/get-questions.js
 M api/get-responses.js
 M api/login-ajax.js
 M api/save-branding.js
 M api/save-office-use.js
 M api/save-questions.js
 M api/submit-feedback.js
 M database_schema.sql
 D frontend/assets/index-BFPCIgv3.js
 D frontend/assets/index-DFpX5M5P.css
 M frontend/index.html
 D frontend_source/dist/assets/index-BFPCIgv3.js
 D frontend_source/dist/assets/index-DFpX5M5P.css
 M frontend_source/dist/index.html
 M frontend_source/package-lock.json
 M frontend_source/package.json
 M frontend_source/src/app/App.tsx
 M frontend_source/src/app/components/AdminDashboard.tsx
 M frontend_source/src/app/components/HospitalSelection.tsx
 D frontend_source/src/app/real_db_data.ts
 M frontend_source/src/services/export.service.ts
 M frontend_source/src/services/printService.ts
 D public/assets/index-BFPCIgv3.js
 D public/assets/index-DFpX5M5P.css
 M public/index.html
?? api/_lib/request.js
?? database_migration_phase2a_ratings.sql
?? docs/
?? frontend/assets/index-DxTaYT3q.js
?? frontend/assets/index-_1GAFhNX.css
?? frontend_source/dist/assets/index-DxTaYT3q.js
?? frontend_source/dist/assets/index-_1GAFhNX.css
?? frontend_source/tsconfig.json
?? public/assets/index-DxTaYT3q.js
?? public/assets/index-_1GAFhNX.css
```

Phase 2B correction pass complete. Awaiting review before Phase 2C.
