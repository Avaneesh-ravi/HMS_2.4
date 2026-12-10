# HMS 2.4 – Phase 2B Independent Verification Report

**Verification Date:** 2026-12-09  
**Verified Branch / HEAD:** `main` @ `8fb1f09` (backup branch `backup/before-hms-corrections` intact at `8fb1f09`)  
**Verification Mode:** Read-only code audit + automated command re-execution (no source code changed, no files deleted, no migrations executed, no commits/pushes/deploys).

---

## Executive Summary

| Section | Status | Summary |
|---|---|---|
| 1. Patient lookup & authentication | **PASS** *(with UX/design risks)* | `get-patient.js` enforces portal/admin JWT (`401`/`403`), hospital isolation, and exact UHID match; OTP/PIN preserved. Token-expiry UX gap in `handleUhidBlur` and pre-existing staff-only portal kiosk requirement noted. |
| 2. Hospital identifier consistency | **FAIL** *(Inactive hospital check bypass on numeric IDs)* | Active hospitals trace cleanly across all 9 flows, **but** `resolveHospitalIdFromDb` (`api/_lib/request.js:41-44`) returns any numeric ID without checking `hospital.status = 'Active'` or row existence. Global `hms_saved_departments` bleed (`App.tsx:578-588`) and unused `handleHospitalSelect` (`App.tsx:1187-1312`) also noted. |
| 3. Dynamic questions | **PASS** *(with cold-start cache risk)* | `get-questions.js` and `submit-feedback.js` remove static fallbacks, `30..35`/`40..42` IDs, and `LIMIT 3`; EN/TA labels, ordering, and `feedback_form_id` preserved. Serverless cold-start `hasCustomConfig` skip risk noted (`App.tsx:781`, `AdminDashboard.tsx:1126`). |
| 4. Patient PII removal | **PASS** | `real_db_data.ts` and `fallback_data.js` removed; 0 source maps; 0 PII exposures across `api/`, `frontend_source/src/`, `frontend_source/dist/`, `frontend/`, and `public/`. |
| 5. API error handling | **PASS** *(with dashboard loading-indicator gap)* | Backend returns proper `400`/`401`/`403`/`405`/`500` without fake fallback data or raw DB error leakage. `HospitalSelection` and `App.tsx` show retry UI; `AdminDashboard.tsx` does not render `isLoadingResponses` in JSX. |
| 6. Existing functionality regression | **PASS** | Submission, bilingual surveys, Hospital Selection, Admin Auth, Form Builder, Department Reports, Office Use/CAPA, Excel/CSV exports, and A4 print remain functional. |
| 7. Automated checks & scans | **PASS** *(unit/build/scans)* / **BLOCKED** *(tsc / live DB)* | Syntax `13/13` PASS, API routes `9 <= 12` PASS, Unit tests `16/16` PASS, Vite build PASS, PII & hardcoded scans `0` hits; standalone `tsc --noEmit` & live PostgreSQL integration checks **BLOCKED**. |

**Final Decision:** **HOLD — CORRECTIONS REQUIRED**  
Fix the numeric inactive-hospital validation gap in `api/_lib/request.js` (Check 2), plus the high-value frontend cache/loading fixes identified below, before proceeding to Phase 2C.

---

## 1. Patient Lookup & Authentication — **PASS (With Documented Risks)**

**Verified Evidence:**
- **Portal Auth Acquisition:** `HospitalSelection.tsx:144-198` authenticates via `POST /api/login-ajax` (`login_type: 'portal'`), setting the `HttpOnly` `hms_portal_token` cookie and storing `portalToken` in `sessionStorage.hms_portal_token` (`lines 190-192`). Admin login (`App.tsx:1791-1816`) sets both `hms_admin_token` and `hms_portal_token`.
- **Token & Credential Transmission:** `App.tsx:972-985` (`handleUhidBlur`) passes `hospital_id` alongside `credentials: 'include'` and `Authorization: Bearer <token>`, mapping both `camelCase` and `snake_case` fields (`lines 988-1002`).
- **Backend Enforcement & Isolation:** `api/get-patient.js:18-62` verifies JWT via `verifyAuthToken`, requires `scope === 'portal' || scope === 'admin'` (`401` on missing/expired/invalid tokens), blocks cross-hospital reads for non-SuperAdmins (`403` at `lines 51-56`), validates UHID (`1..50` chars, `400` at `lines 33-38`), replaces `ILIKE` with exact `LOWER(TRIM(uhid)) = LOWER($1)`, and removes `OR hospital_id = 0` (`lines 58-63`).
- **OTP / PIN / Address Autofill:** `App.tsx:1169-1172` and `1867+` remain untouched and operational.

**Potential Regression / Lockout Risks:**
1. **Silent Token Expiry During UHID Lookup (`App.tsx:983`):** If the 8-hour `portalToken` expires while a form session is open, `GET /api/get-patient` returns HTTP `401`, which `App.tsx:983` (`if (!res.ok) return;`) ignores silently without notifying the user or prompting re-authentication.
2. **Pre-existing Kiosk Auth Gate (`App.tsx:660-706`, `api/_lib/auth.js:19`):** Because `/api/login-ajax?action=session` enforces a valid 8-hour `hms_portal_token` before rendering any hospital feedback form, an unauthenticated patient opening a direct `?hospital_id=...` URL on their own device (or using an expired kiosk after 8 hours) is redirected back to `HospitalSelection` (staff portal login), where staff credentials are required to unlock the form.

---

## 2. Hospital Identifier Consistency — **FAIL (Inactive Hospital Bypass on Numeric IDs)**

**End-to-End Trace (Active Hospitals — Consistent):**
1. **Hospital List:** `api/get-hospitals.js:14-19` queries active hospitals (`COALESCE(LOWER(TRIM(status)), 'active') = 'active'`).
2. **Hospital Selection & Portal Login:** `HospitalSelection.tsx:145, 182-198` posts `selectedHospitalForLogin.id` to `login-ajax`, persists numeric `id` in `sessionStorage`/`localStorage`, and navigates to `?hospital_id=<hospitalCode || slug || id>` (`App.tsx:2280-2282`).
3. **App Initialization & Auth Check:** `App.tsx:590-690` loads `/api/get-hospitals`, resolves matching hospital to numeric `resolved.id`, verifies `portalHospitalId === resolved.id` via `login-ajax?action=session`, and stores `resolved.id`.
4. **Patient Lookup / Questions / Submit:** `App.tsx` sends `resolved.id` (`selectedHospital.id`) to `get-patient.js`, `get-questions.js`, and `submit-feedback.js`.
5. **Admin Login & Dashboard:** `App.tsx:1760, 1793` authenticates against `selectedHospital?.id` and saves `hms_auth_hospital_id`, which `AdminDashboard.tsx:500-510` (`getEffectiveHospitalId`) passes to `get-responses.js`, `get-questions.js`, `save-questions.js`, and `save-branding.js`. All backend routes call `resolveHospitalIdFromDb` in `api/_lib/request.js`.

**Failures & Regression Risks Identified:**
1. **[FAIL — Security / Integrity] Inactive or Non-Existent Numeric Hospital IDs Accepted (`api/_lib/request.js:41-44`):**
   - When a non-numeric `slug`/`hospital_code` is provided, `resolveHospitalIdFromDb` (`lines 48-58`) filters `WHERE COALESCE(LOWER(TRIM(status)), 'active') = 'active'`.
   - **However**, when a **numeric** identifier is passed (`lines 41-44`), `resolveHospitalIdFromDb` returns `numericId` immediately **without querying the `hospital` table or checking `status`**. Furthermore, `api/login-ajax.js:130-165` does not check `hospital.status` on numeric hospital IDs. Consequently, an inactive hospital (`status = 'Inactive'`) can still be queried or modified by passing its numeric ID (`?hospital_id=5` or `body.hospital_id: 5`) to `get-questions.js`, `submit-feedback.js`, `get-responses.js`, `get-patient.js`, `save-questions.js`, `save-branding.js`, and `login-ajax.js`.
   - **Required Correction:** Query `hospital` for numeric IDs as well (`WHERE hospital_id = $1 AND COALESCE(LOWER(TRIM(status)), 'active') = 'active'`), returning `null` if inactive or nonexistent. *(Update unit test DB mocks to return an active row when resolving numeric hospital IDs.)*
2. **[Regression Risk] Super Admin Multi-Hospital Context (`App.tsx:1793-1795`, `AdminDashboard.tsx:500-510`):** If `system_admin` (`hospital_id = 0`) authenticates while `selectedHospital` is unset/null, `userHid` becomes `0`, and `AdminDashboard` passes `hospital_id=0` to `get-responses.js`, which fails with HTTP `400` (`!hospitalId` at `get-responses.js:21`).
3. **[Regression Risk] Unscoped `hms_saved_departments` (`App.tsx:578-588`):** `useEffect` on `[showAdminDashboard]` reads global `localStorage.getItem('hms_saved_departments')`, risking cross-hospital department bleed if an admin switches hospitals in the same browser.
4. **[Code Hygiene] Dead Legacy `handleHospitalSelect` (`App.tsx:1187-1312`):** Contains an unwired duplicate question fetcher that still checks `j.data.length > 0`, falls back `hid = hospital?.id || 1`, and omits `setActiveFeedbackFormId`.

---

## 3. Dynamic Questions — **PASS (With Cold-Start Cache Risk)**

**Verified Evidence:**
- `api/get-questions.js:51-155` fetches `feedback_form` for `hospital_id`, joins `feedback_form_rating_question` -> `rating_question` and `feedback_form_yesno_question` -> `yesno_question` ordered by `display_order ASC, id ASC`, and scopes fallback queries strictly to `hospital_id = $1` with no `IN (30..35)`, no `IN (40..42,1..3)`, no `hospital_id IS NULL`, and no `LIMIT 3`.
- EN/TA labels (`label`, `tamilLabel`), `ratingMode`, `cardColor`/`backgroundColor`, `describe_issue_trigger`, `active`/`status`, and `feedback_form_id` (`line 146`) are preserved. Existing numeric IDs update in-place in `api/save-questions.js:148-184, 236-242`, while `new_*` IDs insert and return new DB IDs (`lines 133-147, 227-235`).
- `api/submit-feedback.js:108-124, 234-251` resolves `feedback_form_id` dynamically and eliminates hardcoded `qId: 30..35` / `yId: 40..42` inserts.

**Regression Risks Identified:**
1. **Serverless Cold-Start Stale Cache Lock (`App.tsx:781`, `AdminDashboard.tsx:1126`, `api/get-questions.js:27-39`):**
   - `save-questions.js` sets `SAVED_QUESTIONS_BY_HOSPITAL[hospitalId]` (`is_custom: true`) only in warm container memory, and `AdminDashboard.tsx` sets browser `localStorage.setItem('hms_has_custom_config_hospital_${hid}', 'true')`.
   - After a serverless cold start, `get-questions.js` reads PostgreSQL directly and does **not** return `is_custom: true`. Both `App.tsx:781` (`if (data.is_custom || !hasCustomConfig)`) and `AdminDashboard.tsx:1126` (`if (!hasCustomConfig || data.is_custom)`) then **skip syncing DB questions**, locking that browser onto old `localStorage` data until another container save happens.
   - **Required Correction:** Remove the `!hasCustomConfig` / `data.is_custom` gate so PostgreSQL DB responses always take precedence over `localStorage` when `/api/get-questions` succeeds.
2. **Pre-existing Minor Note (`api/save-questions.js:236-242`):** Numeric Yes/No updates execute `UPDATE yesno_question` without an existence-check insert fallback if the numeric ID does not yet exist in DB.

---

## 4. Patient PII Removal — **PASS**

**Inspected Locations:** `api/`, `frontend_source/src/`, `frontend_source/dist/`, `frontend/`, `public/`.
- Deleted files confirmed absent: `frontend_source/src/app/real_db_data.ts`, `api/_lib/fallback_data.js`.
- **Source maps check (`*.map`):** **0** source map files generated across `frontend_source/dist/`, `frontend/`, and `public/`.
- **Deep scan across source + built HTML/JS assets:** **0** matches for patient names, phone numbers, email addresses, UHID prefixes, `REAL_DB_RESPONSES`, `FALLBACK_RESPONSES`, `REAL_DB_QUESTIONS`, or `FALLBACK_QUESTIONS` originating from the deleted datasets.
- **Bundle Size:** Output asset `index-CUPUU_rh.js` measures **739.97 kB** (reduced from `1,316.76 kB` when static patient PII was bundled).

---

## 5. API Error Handling — **PASS (With Dashboard Loading Indicator Gap)**

**Verified Evidence:**
- **No Fake Fallback Data / No Raw DB Errors:**
  - `api/get-questions.js:158-163` and `api/get-responses.js:289-294` return HTTP `500` `{ success: false, message }` (HTTP `400` on invalid/missing `hospital_id`) without raw `err.message` or fallback mock datasets.
  - All 9 endpoints (`get-hospitals`, `get-patient`, `get-questions`, `get-responses`, `login-ajax`, `save-branding`, `save-office-use`, `save-questions`, `submit-feedback`) expose zero raw database error details in client responses.
- **Valid Empty States:** `api/get-questions.js` and `api/get-responses.js` return HTTP `200` with `[]` (`summary.averageRating: 0`, `recommendRate: 0`) when queries succeed with 0 rows.
- **Frontend States:**
  - `HospitalSelection.tsx:368-390` clearly separates spinner (`loadingHospitals`), Retry error banner (`error`), empty DB catalog (`hospitals.length === 0`), and empty search match.
  - `App.tsx:2286-2297` displays `questionsError` Retry banner cleanly.
  - `AdminDashboard.tsx:2166-2177` renders `apiError` banner with Retry button and empty state text (`lines 2274, 3034`) when `responses.length === 0`.

**Gap Identified:**
1. **`AdminDashboard.tsx:850, 2248-2350, 3034` Missing Loading UI:** `isLoadingResponses` is updated (`true` -> `false`) in state, **but never referenced in JSX**. During initial fetch, the Overview & Responses views briefly display `0` counts and `"No recent activity found."` / `"No matching responses found"` before API data arrives.
   - **Required Correction:** Show a loading indicator in `AdminDashboard.tsx` while `isLoadingResponses` is `true` so initial loading is distinguishable from an empty database result.

---

## 6. Existing Functionality Regression Review — **PASS**

Reviewed without modifying code:
- **Patient feedback submission:** Validation (`validatePatientInfo`), EN/TA bilingual labels/toasts, `op_date` / `why_choose_us` (`App.tsx:1358-1590`), dynamic `feedback_form_id` resolution, and atomic `submit-feedback.js` DB writes remain intact.
- **Hospital selection & Admin authentication:** `HospitalSelection.tsx`, `login-ajax.js` DB bcrypt + JWT, and `App.tsx` auto-timeout / logout flows remain intact.
- **Admin Dashboard, Form Builder, Reports, Analytics, Office Use, Exports & Print:** `departmentReportData` (`AdminDashboard.tsx:1538+`), `@dnd-kit` Form Builder reorder/save (`save-questions.js`), CAPA modal (`save-office-use.js`), Excel/CSV exports (`export.service.ts`), and A4 print (`printService.ts`) remain functional. *(Cosmetic pre-existing note: Overview stat cards at `AdminDashboard.tsx:2276, 2290, 2300, 2334` still display static trend labels and a hardcoded 4.5-star icon set.)*

---

## 7. Automated Verification & Check Results

| Verification Check | Outcome | Exact Results |
|---|---|---|
| API JS syntax (`node --check` on `api/**/*.js`) | **PASS** | `13/13` files syntax OK (`9` top-level routes + `4` `_lib` helpers) |
| Vercel API route count (`api/*.js`) | **PASS** | `9` functions (`<= 12` Hobby plan limit) |
| Existing unit tests (`node --experimental-test-module-mocks --test`) | **PASS** | `16/16` passed, `0` failed, `0` skipped across `6` suites (`238.21ms`) |
| Frontend production build (`npm run build`) | **PASS** | `1,936` modules built (`3.91s`), `index-CUPUU_rh.js` synced to `frontend/` and `public/` |
| Hardcoded ID / question / PII / source map scans | **PASS** | `0` `.map` files; `0` PII matches; `0` hardcoded hospital/question maps in source |
| TypeScript check (`npx --prefix frontend_source tsc --noEmit`) | **BLOCKED** | `typescript` is not installed in `frontend_source/package.json` (`tsc` command unavailable; `App.tsx` retains `// @ts-nocheck`) |
| Live PostgreSQL schema & integration verification | **BLOCKED** | `.env`, `DATABASE_URL`, and `DB_HOST` absent locally; live DB unchanged |

---

## 8. Final Decision

### **HOLD — CORRECTIONS REQUIRED**

Before advancing to **Phase 2C**, apply these targeted corrections:
1. **[Required — Check 2 Failure]** Update `resolveHospitalIdFromDb` in [request.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/request.js#L41-L58) (and `login-ajax.js` lookup if needed) so **numeric** hospital IDs are verified in PostgreSQL `hospital` for existence and `status = 'Active'`, preventing inactive hospitals from being accessed via numeric `?hospital_id=`.
2. **[Recommended High-Value Fixes Prior to Phase 2C]**
   - Remove the stale `!hasCustomConfig` / `data.is_custom` skip condition in [App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx#L781) and [AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx#L1126) so DB questions always sync cleanly across serverless cold starts, and remove global `hms_saved_departments` bleed ([App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx#L578-L588)) and dead `handleHospitalSelect` ([App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx#L1187-L1312)).
   - Render a clean loading state for `isLoadingResponses` in [AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx#L850) so initial loading is distinct from an empty database.
   - Surface a non-blocking session-expired notice in `handleUhidBlur` ([App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx#L983)) when `/api/get-patient` returns `401`.
