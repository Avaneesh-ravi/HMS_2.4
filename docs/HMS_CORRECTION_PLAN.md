# HMS 2.4 (HMS_V6.6) — File-by-File Correction Plan

**Target Branch (Next Phase):** Create/work from `main` (safely backed up on `backup/before-hms-corrections` at `8fb1f09585826c7ed46f5222f4029e5c92a8cb93`).  
**Constraints:** Preserve all working UI, bilingual EN/TA support, Vercel Hobby 12-serverless-function limit (`api/` <= 12 files), and PostgreSQL schema compatibility.

---

## Recommended Correction Order

1. **Phase 2A — Database & Shared Backend Helpers (Foundation & Critical SQL Bugs)**
2. **Phase 2B — API Endpoint Fixes & Error Handling**
3. **Phase 2C — Dynamic Hospital & Form Data Resolution (Remove Hardcoded IDs & Static PII)**
4. **Phase 2D — Frontend Consolidation, Type Safety & Duplicate Cleanup**
5. **Phase 2E — Unused Files / Repo Hygiene & End-to-End Verification**

---

## File-by-File Plan

### Phase 2A: Shared Backend Helpers & SQL Schema Compatibility

| File | Action | Exact Changes | Risk |
|---|---|---|---|
| `api/_lib/request.js` *(new helper in `_lib/`, 0 new Vercel routes)* | Create | Extract shared `resolveHospitalId(rawId)` (async DB lookup by `hospital_id`, `hospital_code`, or `slug` with numeric fallback), `parseMultipart(buffer, boundary)`, and `parseRequestBody(req)` | Low |
| `database_schema.sql` & `database_migration_cleanup.sql` | Update | Add nullable `submission_id BIGINT` column + index on `ratings(submission_id)` (preserving existing rows without breaking legacy queries) so multi-visit patients keep per-submission ratings isolated | Low |

### Phase 2B: Backend API Endpoints (`api/*.js`)

| File | Action | Exact Changes | Risk |
|---|---|---|---|
| `api/save-questions.js` | Fix & Refactor | 1. Fix CRITICAL SQL bug on lines 207–221 (`VALUES ($1, $2, $3, $4, 1, $5, $6, 'Active')` matching all 8 columns & 8 params).<br>2. Use shared `resolveHospitalId` from `api/_lib/request.js`.<br>3. Return proper `500 { success: false, error }` when DB transaction fails instead of masking with HTTP `200`. | High |
| `api/submit-feedback.js` | Fix & Refactor | 1. Use shared `parseRequestBody`, `parseMultipart`, `resolveHospitalId`.<br>2. Persist `op_date` on `patient` and `why_choose_us` into `referral` table.<br>3. Store `submission_id` on `ratings` inserts (when column exists).<br>4. Replace hardcoded fallback question IDs (30–35 / 40–42) with dynamic active questions lookup for that `hospital_id`.<br>5. Return HTTP `500` on DB transaction failure instead of `200 { success: true, fallback: true }`. | High |
| `api/get-responses.js` | Fix & Refactor | 1. Query `ratings` by `submission_id` first, falling back to `patient_id` only for legacy rows where `ratings.submission_id IS NULL`.<br>2. Query real `referral` rows instead of returning hardcoded `whyChooseUs` array.<br>3. Remove runtime `CREATE TABLE IF NOT EXISTS complaint_review` + empty catch.<br>4. Return HTTP `500` on DB error instead of silently returning `FALLBACK_RESPONSES`. | High |
| `api/get-questions.js` | Fix & Refactor | 1. Return `form.feedback_form_id` so the frontend submits with the hospital's actual `feedback_form_id`.<br>2. Remove hardcoded `OR question_id IN (30..35)` / `LIMIT 3` cross-hospital fallback leaks; filter strictly by `hospital_id`.<br>3. Remove `FALLBACK_QUESTIONS_BY_HOSPITAL` / `FALLBACK_YESNO_BY_HOSPITAL` / `FALLBACK_DEPTS_BY_HOSPITAL` when DB query succeeds; return explicit `500` on DB connection error. | Medium |
| `api/get-patient.js` | Fix | Replace `parseInt(req.query.hospital_id)` with `resolveHospitalId` from `api/_lib/request.js` so alphanumeric hospital codes (`apl-8092`) work cleanly; return proper `400`/`500` status codes on errors. | Low |
| `api/save-branding.js` | Fix & Refactor | Use shared `parseRequestBody`, `parseMultipart`, `resolveHospitalId`; return `500 { success: false }` on DB failure instead of `200`. | Medium |
| `api/save-office-use.js` | Fix & Refactor | Use shared `parseRequestBody` / `parseMultipart`; remove runtime `CREATE TABLE IF NOT EXISTS complaint_review`. | Low |
| `api/login-ajax.js` | Refactor | Use shared `resolveHospitalId` from `api/_lib/request.js` (lookup by `hospital_code` / `slug` in DB instead of hardcoded `apl`/`cmc`/`gov`). | Low |
| `api/_lib/fallback_data.js` | Remove / Deprecate | Remove static 841 KB PII response dataset once `api/get-responses.js` returns real DB errors cleanly. | Medium |

### Phase 2C & 2D: Frontend Consolidation, Dynamic Data & Type Safety (`frontend_source/src/`)

| File | Action | Exact Changes | Risk |
|---|---|---|---|
| `frontend_source/src/app/App.tsx` | Refactor & Fix | 1. Remove `// @ts-nocheck` and duplicate `Question` / `BrandingSettings` interfaces; import shared types from `../types`.<br>2. Replace hardcoded `resolveHospital()` (`1`/`2`/`3` switch) with `/api/get-hospitals` lookup by `id`, `hospitalCode`, or `slug` so Hospital 4+ works dynamically.<br>3. Store and send active `feedbackFormId` from `/api/get-questions` instead of hardcoded `1`.<br>4. Replace hardcoded `.php` paths + 4x duplicated `getApiUrl` with centralized `services/api.service.ts` calls (`/api/...`).<br>5. Surface real error toast if `/api/submit-feedback` returns non-OK HTTP status instead of showing false success.<br>6. Remove dependency on static `REAL_DB_RESPONSES` patient PII. | High |
| `frontend_source/src/app/components/AdminDashboard.tsx` | Refactor & Fix | 1. Remove duplicate local `BrandingSettings`, `Question`, `FeedbackResponse`, `OfficeUse` interfaces (use `../../types`).<br>2. Render the existing `<OfficeUseModal />` component (or remove unused `OfficeUseModal.tsx` — consolidate into 1 modal component instead of duplicating 250 lines inline).<br>3. Replace 4x duplicated `getApiUrl` + raw `fetch` with `services/api.service.ts`.<br>4. Handle `401`/`403` responses by clearing expired admin state and prompting re-login instead of falling back silently to `REAL_DB_RESPONSES`.<br>5. Replace `DEFAULT_HOSPITAL_BRANDING` / `filterResponsesByHospital` hardcoded UHID prefix guesses (`APL`/`CMC`/`GH`) with DB `hospital_id`. | High |
| `frontend_source/src/app/components/HospitalSelection.tsx` | Refactor | Remove hardcoded 3-hospital fallback array & hardcoded `getHospitalCode` (`apl-8092` etc.); rely on `hospital.hospitalCode` / `hospital.slug` / `hospital.id` from `/api/get-hospitals`. | Medium |
| `frontend_source/src/services/api.service.ts` | Expand | Centralize `getEffectiveHospitalId`, `fetchQuestions`, `fetchPatientByUhid`, `submitFeedback`, `fetchHospitalResponses`, `saveQuestionsConfig`, `saveHospitalBranding`, `saveOfficeUseAction` with consistent auth headers and error handling. | Medium |
| `frontend_source/src/app/real_db_data.ts` | Trim / Remove | Remove 847 KB static `REAL_DB_RESPONSES` patient PII array (keep only minimal empty/schema defaults if needed, or remove completely once API-driven). | Medium |
| `frontend_source/src/services/export.service.ts` & `printService.ts` | Minor Fix | Replace hardcoded `'Apollo Healthcare Center'` default hospital name fallback with `'Healthcare Center'` (passed dynamically from branding). | Low |

### Phase 2E: Unused Files & Build Cleanup (Optional with User Approval)

| Files / Folders | Action | Reason | Risk |
|---|---|---|---|
| `frontend_source/src/app/components/ui/*` (47 unused files), `figma/ImageWithFallback.tsx`, `ToggleSwitch.tsx` | Remove | Zero imports anywhere in active codebase. | Low |
| `frontend_source/src/imports/pasted_text/*`, `guidelines/`, `ATTRIBUTIONS.md`, `default_shadcn_theme.css`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` | Remove | Unused Figma Make starter boilerplate & conflicting pnpm lockfile (project uses npm). | Low |
| `frontend/` vs `public/` (`frontend_source/sync-dist.js`) | Consolidate | Keep `public/` (served by `vercel.json`) and remove duplicate `frontend/` build target if confirmed not used by external scripts. | Low |
| Root non-runtime prompt `.md` & `.pdf` files + unused `puppeteer-core` / `pdf-lib` in root `package.json` | Archive / Remove | Clean up ~12 MB of non-runtime prompt notes and report PDFs if no longer needed in Git. | Low |

---

## Verification Checklist (To Run After Each Phase)
- `node --check` on all `api/**/*.js` files + unit tests on auth & multi-hospital isolation.
- TypeScript check (`tsc --noEmit`) after removing `// @ts-nocheck` and duplicate interfaces.
- `npm run build` (`vite build && node sync-dist.js`) verifying clean bundle size reduction.
- Verify Vercel serverless function count remains `<= 12` (`9` endpoints in `api/*.js`).
- End-to-end smoke check: Hospital Selection -> Portal Login -> Patient Wizard (EN/TA, OP/IP, Ratings, Yes/No `Describe Issue`, Submit) -> Admin Login -> Overview/Responses/Report/Export/Print/Form Builder/Branding/Office Use -> Back to Form -> Logout.
