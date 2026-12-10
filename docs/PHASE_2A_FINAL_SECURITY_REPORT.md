# HMS 2.4 – Phase 2A Final Security Report

**Date:** 2026-12-09  
**Base Commit / Backup Branch:** `8fb1f09` (`main`, backed up at `backup/before-hms-corrections`)  
**Scope:** Remediation of client-facing database error exposure (`Check 5`) across `api/` and optimistic toast notifications on department quick-add / quick-remove in `AdminDashboard.tsx`.  
**Execution Status:** Uncommitted working tree changes only — **no database migration, deployment, commit, or push was executed.**

---

## 1. Files Changed

### Files Modified in This Security & Notification Pass
1. [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L358-L364) — Removed `error: err.message` from HTTP `500` response; returned `{ success: false, message: 'Unable to submit feedback. Please try again.' }` while keeping `console.error(...)` server-side.
2. [api/save-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-questions.js#L290-L300) — Removed `error: err.message` from HTTP `500` response; returned `{ success: false, message: 'Unable to save questions. Please try again.' }` while keeping `console.error(...)` server-side.
3. [api/save-branding.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-branding.js#L67-L74) — Removed `error: error.message` from HTTP `500` response; returned `{ success: false, message: 'Unable to save branding settings. Please try again.' }` while keeping `console.error(...)` server-side.
4. [api/save-office-use.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-office-use.js#L120-L130) — Removed `'Database error: ' + dbErr.message` and `err.message` from both HTTP `500` responses; returned `{ success: false, message: 'Unable to save office use details. Please try again.' }` while preserving `console.error(...)`.
5. [api/get-patient.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-patient.js#L67-L73) — Added `console.error('Error in get-patient API:', err)` server-side; replaced `{ success: false, error: err.message }` (HTTP `200`) with HTTP `500` `{ success: false, message: 'Unable to look up patient details. Please try again.' }`.
6. [api/get-hospitals.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-hospitals.js#L42-L48) — Removed `error.message` from HTTP `500` response; returned `{ success: false, message: 'Unable to load hospitals. Please try again.' }` while preserving `console.error(...)`.
7. [frontend_source/src/app/components/AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx#L1471-L1522) (`persistDepartmentMutation`, invoked at [lines 2544–2568](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx#L2544-L2568)) — Replaced duplicate optimistic department Add/Remove handlers with one shared async helper that updates state, updates `localStorage`, and shows `toast.success(...)` only after `/api/save-questions` confirms `res.ok && json.success`, displaying one `toast.error(...)` on failure without duplicate notifications.
8. Regenerated frontend build & synchronized bundles: `frontend_source/dist/*`, `frontend/*`, `public/*` (`index-Ct88MJ_h.js`).
9. Created this report: [docs/PHASE_2A_FINAL_SECURITY_REPORT.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2A_FINAL_SECURITY_REPORT.md).

*(Also updated the 3 corresponding negative-path assertions in the off-repo scratch unit test script `phase2a.test.mjs` so assertions verify sanitized `message` and `res.body.error === undefined`.)*

---

## 2. Security Issues Fixed

1. **Sanitized Public Feedback Endpoint Error Leakage (`api/submit-feedback.js`):**
   - Previously returned `error: err.message` on any database or pool exception from a public, unauthenticated POST endpoint, potentially exposing PostgreSQL column/constraint names, SQL syntax errors, or host configuration errors. Now returns only `'Unable to submit feedback. Please try again.'` with HTTP `500`.
2. **Sanitized Admin Configuration Endpoints (`api/save-questions.js`, `api/save-branding.js`, `api/save-office-use.js`):**
   - Removed raw `err.message` / `error.message` / `'Database error: ' + dbErr.message` fields from all HTTP `500` client responses while retaining full stack/message logging in server logs (`console.error`).
3. **Sanitized Catalog & Patient Lookup Endpoints (`api/get-hospitals.js`, `api/get-patient.js`):**
   - Eliminated `error.message` and `err.message` exposure in HTTP JSON responses across all remaining `api/*.js` files (`get-patient.js` also now logs server-side and uses HTTP `500` for unhandled DB exceptions).
4. **Eliminated Optimistic Success Toasts on Department Mutations (`AdminDashboard.tsx`):**
   - Quick-add (`Add`) and quick-remove (`Trash2`) buttons no longer mark departments saved before `/api/save-questions` responds with HTTP OK and `success: true`, and surface a single `toast.error` when persistence fails.

---

## 3. Remaining Error Exposure & Handling Risks

1. **Read-Endpoint Fallback Behavior (Scoped for Phase 2B):**
   - [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js#L320-L357) and [api/get-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-questions.js#L212-L241) do not leak raw `err.message`, **but** still return HTTP `200` static/cached fallback datasets when PostgreSQL reads fail (scheduled for Phase 2B).
2. **Form Builder Card Edits Before Clicking "Save Configuration" (`AdminDashboard.tsx` lines `1286–1335`):**
   - Question edit/delete/add modal actions intentionally toast local card updates prior to pressing the main `"Save Configuration"` button (`handleSaveQuestions`), which performs the backend DB save.
3. **Non-API Environment Dependencies:**
   - Because PostgreSQL connection tests remain blocked locally due to missing `.env` / `DATABASE_URL`, live Supabase SQL error paths have only been exercised against mocked `pg` pool failures.

---

## 4. Test Results

| Check | Outcome | Details |
|---|---|---|
| `node --check` on `api/**/*.js` | **PASS (14/14)** | All 9 routes + 5 `_lib/` modules syntax-checked with zero errors |
| Top-level `api/*.js` count | **PASS (9 <= 12)** | Preserves Vercel Hobby 12-serverless-function limit |
| Re-scan of `api/` for `.message`, `.stack`, raw DB errors | **PASS (0 client leaks)** | Only `login-ajax.js:177` & `261` reference `.message`, inside server-only `console.warn(...)`; zero HTTP responses reference `.message`, `.stack`, or raw DB error objects |
| Phase 2A Unit Tests (`node --experimental-test-module-mocks --test`) | **PASS (14/14)** | All 6 suites / 14 tests passed (0 failed, 0 skipped, `265.62ms`), verifying sanitized `500` error messages (`res.body.error === undefined`), rollback behavior, SQL fixes, helper functions, and `submission_id` isolation |
| Live PostgreSQL / Supabase Integration Tests | **BLOCKED** | `.env`, `DATABASE_URL`, and `DB_HOST` absent locally; live DB unchanged |

---

## 5. Build Results

- Command: `npm run build` (`vite build && node sync-dist.js`)
- Outcome: **PASS**
  - Transformed `1937` modules in `4.29s`.
  - Emitted `dist/assets/index-Ct88MJ_h.js` (`1,316.76 kB`) and `dist/assets/index-DFpX5M5P.css` (`158.33 kB`).
  - Cleaned stale assets (`index-BTgBg7gZ.js`) and synced fresh bundles + `index.html` to `frontend/` and `public/`.

---

## 6. Final Git Status

- **Current Branch & HEAD:** `main` @ `8fb1f09` (`Remove unnecessary archive, scratch, and screenshots directories and update documentation`)
- **Backup Branch:** `backup/before-hms-corrections` intact at `8fb1f09`.
- **Modified (staged: none):**
  - `api/get-hospitals.js`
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
  - Synced build files (`frontend/index.html`, `frontend/assets/index-BFPCIgv3.js` deleted, `frontend_source/dist/index.html`, `frontend_source/dist/assets/index-BFPCIgv3.js` deleted, `public/index.html`, `public/assets/index-BFPCIgv3.js` deleted)
- **Untracked:**
  - `api/_lib/request.js`
  - `database_migration_phase2a_ratings.sql`
  - `docs/` (`HMS_AUDIT_REPORT.md`, `HMS_CORRECTION_PLAN.md`, `PHASE_2A_IMPLEMENTATION_REPORT.md`, `PHASE_2A_VERIFICATION_REPORT.md`, `PHASE_2A_FINAL_SECURITY_REPORT.md`)
  - Fresh bundle assets (`frontend/assets/index-Ct88MJ_h.js`, `frontend_source/dist/assets/index-Ct88MJ_h.js`, `public/assets/index-Ct88MJ_h.js`)

---

## 7. Non-Execution & Safety Confirmation

- **Database Migration:** `database_migration_phase2a_ratings.sql` was **NOT executed** against any live or staging database.
- **Deployment:** **No Vercel deployment** was triggered.
- **Git Operations:** **No `git commit` or `git push`** was executed; all Phase 2A changes remain uncommitted in the working tree for final user review.
