# HMS 2.4 (HMS_V6.6) — Phase 1 Full-Stack Repository Audit Report

**Audit Date:** 2026-12-09  
**Repository:** `HMS_2.4` (Workspace: `c:\xampp\htdocs\HMS_V6.6`)  
**Git Branch:** `main` (`origin/main`)  
**Audited Commit:** `8fb1f09585826c7ed46f5222f4029e5c92a8cb93`  
**Backup Branch Created:** `backup/before-hms-corrections` (at `8fb1f09585826c7ed46f5222f4029e5c92a8cb93`)  
**Working Tree Status:** Clean prior to report generation (no application source code modified during Phase 1)

---

## 1. Executive Architecture Overview

The application is a multi-hospital **Patient Feedback & Analytics Platform** built as a React + TypeScript Single Page Application (SPA) backed by Vercel Node.js Serverless Functions and a Supabase PostgreSQL database.

```plaintext
┌──────────────────────────────────────────────────────────────────────────┐
│ Browser Client (public/index.html -> React 18 + TS + Tailwind v4 + Vite)│
│  ├── HospitalSelection.tsx  (Hospital Search + Portal Login)            │
│  ├── App.tsx                (Bilingual EN/TA Patient Feedback Wizard)   │
│  └── AdminDashboard.tsx     (KPIs, Responses, Analytics, Reports, Form  │
│                              Builder, Branding, Office Use Resolution)   │
└───────────────┬─────────────────────────────────────────┬────────────────┘
                │ Patient Flow (Public / Portal JWT)      │ Admin Flow (Admin JWT + Bearer/Cookie)
                ▼                                         ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Vercel Serverless Functions (api/*.js — 9 functions, Hobby limit = 12)   │
│  ├── api/get-hospitals.js      ├── api/login-ajax.js (JWT + bcrypt)      │
│  ├── api/get-questions.js      ├── api/get-responses.js [Admin JWT]      │
│  ├── api/get-patient.js        ├── api/save-questions.js [Admin JWT]     │
│  └── api/submit-feedback.js    ├── api/save-branding.js [Admin JWT]      │
│                                └── api/save-office-use.js [Admin JWT]    │
│  Shared Helpers (api/_lib/): auth.js | db.js | store.js | fallback_data.js│
└────────────────────────────────────────┬─────────────────────────────────┘
                                         │ pg.Pool (SSL, port 5432)
                                         ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ Supabase PostgreSQL (18 active tables, RLS enabled without anon policies)│
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Subsystem-by-Subsystem Inspection

### 2.1 Frontend Structure (`frontend_source/`)
- **Entry & Build:** [frontend_source/src/main.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/main.tsx), [frontend_source/vite.config.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/vite.config.ts), [frontend_source/sync-dist.js](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/sync-dist.js) (syncs `dist/` to both `frontend/` and `public/`).
- **Root Coordinator:** [App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx) (~3,858 lines) handles URL hospital resolution, `/api/login-ajax?action=session` verification, bilingual EN/TA switching, 4-step patient feedback wizard, OTP/email UI guards, pincode/location autofill, inactivity reset timers, and the Admin Login modal.
- **Hospital Picker & Portal Unlock:** [HospitalSelection.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/HospitalSelection.tsx) (~399 lines) fetches `/api/get-hospitals` and authenticates portal access via `/api/login-ajax` (`login_type: 'portal'`).
- **Admin Dashboard:** [AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx) (~5,086 lines) renders Overview KPIs, Responses table, Feedback Report + Analytics (`recharts`), Branding Settings, Form Builder (`@dnd-kit/core`, `@dnd-kit/sortable`), and Office Use complaint resolution.
- **Services & Types:**
  - [api.service.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/api.service.ts) (`getAdminAuthHeaders`, `fetchHospitalResponses`, `saveOfficeUseAction` — currently unused by `AdminDashboard.tsx`, which implements inline fetches).
  - [export.service.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/export.service.ts) (UTF-8 `.xls` XML/HTML and 3-section `.csv` generator).
  - [printService.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/printService.ts) (A4 full-width HTML print engine for single responses and department reports).
  - [types/](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/types) (`admin.types.ts`, `feedback.types.ts`, `office-use.types.ts`).

### 2.2 Backend Structure & API Endpoints (`api/`, `vercel.json`)
- **9 Active Serverless Endpoints** (Vercel Hobby max is 12):
  1. `GET /api/get-hospitals` ([api/get-hospitals.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-hospitals.js))
  2. `GET /api/get-patient` ([api/get-patient.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-patient.js))
  3. `GET /api/get-questions` ([api/get-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-questions.js))
  4. `POST /api/submit-feedback` ([api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js))
  5. `POST/GET /api/login-ajax` ([api/login-ajax.js](file:///c:/xampp/htdocs/HMS_V6.6/api/login-ajax.js)) — login, `action=session`, `action=logout-admin`, `action=logout`
  6. `GET /api/get-responses` ([api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js)) — protected by `requireAdminAuth`
  7. `POST /api/save-questions` ([api/save-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-questions.js)) — protected by `requireAdminAuth`
  8. `POST /api/save-branding` ([api/save-branding.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-branding.js)) — protected by `requireAdminAuth`
  9. `POST /api/save-office-use` ([api/save-office-use.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-office-use.js)) — protected by `requireAdminAuth`
- **Routing:** [vercel.json](file:///c:/xampp/htdocs/HMS_V6.6/vercel.json) maps legacy `/api/backend/*/*.php` URLs to `/api/*.js` and rewrites SPA paths to `/public/index.html` with `no-cache, no-store` headers.

### 2.3 Database Configuration & Schema
- **Connector:** [api/_lib/db.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/db.js) reads `DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS` from environment variables (no hardcoded credentials).
- **Schema:** [database_schema.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_schema.sql) defines 18 normalized tables (`appreciation`, `complaint_review`, `department`, `device_binding`, `feedback_form`, `feedback_form_rating_question`, `feedback_form_yesno_question`, `feedback_submission`, `hospital`, `hospital_admin`, `patient`, `rating_question`, `ratings`, `referral`, `suggestion`, `system_admin`, `yesno_answer`, `yesno_question`).
- **Migration Script:** [database_migration_cleanup.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_cleanup.sql) drops legacy duplicate tables (`feedbacks`, `patients`, `hospitals`) and updates admin `bcrypt` hashes on existing databases.

### 2.4 Authentication Implementation
- [api/login-ajax.js](file:///c:/xampp/htdocs/HMS_V6.6/api/login-ajax.js) + [api/_lib/auth.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/auth.js) perform DB-only authentication against `hospital_admin` and `system_admin` using `bcryptjs`, issuing HS256 JWTs in `HttpOnly` cookies (`hms_portal_token`, `hms_admin_token`) and JSON bearer tokens.

### 2.5 Patient Feedback, Hospital Config, Questions, Reports & Export
- **Patient Feedback:** UHID lookup -> Step 1 Demographics & OP/IP validation -> Step 2 Service Ratings -> Step 3 Yes/No with `describeIssueTrigger` (`no`/`yes`/`both`/`never`) -> Step 4 Suggestions, Staff Appreciation, Why Choose Us -> `POST /api/submit-feedback`.
- **Question & Department Management:** Admin Form Builder saves rating questions (`rating_grade = "mode|#color"`), Yes/No questions (`describe_issue_trigger`), departments (`is_active` sync), and `feedback_form` layout settings via `/api/save-questions`.
- **Reports, Analytics & Export:** `AdminDashboard.tsx` aggregates KPIs, department breakdowns, and complaint resolution (`complaint_review`), exporting via `export.service.ts` and printing via `printService.ts`.

### 2.6 Documentation & Test Files
- Active docs: [README.md](file:///c:/xampp/htdocs/HMS_V6.6/README.md), [TOI_DOCUMENT.md](file:///c:/xampp/htdocs/HMS_V6.6/TOI_DOCUMENT.md), [AI_DEVELOPMENT_CONTEXT.md](file:///c:/xampp/htdocs/HMS_V6.6/AI_DEVELOPMENT_CONTEXT.md), [.env.example](file:///c:/xampp/htdocs/HMS_V6.6/.env.example).
- Legacy/extra root docs & PDFs: `DESIGN_SPEC.md`, `TEST_REPORTS_AND_CORRECTIONS.md`, `analysis_results.md`, `implementation_plan.md`, `COMPREHENSIVE_PROJECT_REPORT_PROMPT.md`, `QA_TEST_REPORT_MATRIX_PROMPT.md`, `VISUAL_ASSETS_AND_IMAGE_PROMPTS.md`, and 4 `.pdf` files (~12 MB).
- Local-only gitignored folder: `HMS_V2.2/`.

---

## 3. Detailed Issues Inventory (By Category & Risk)

### A. Inconsistent Database Queries & SQL Bugs
1. **[CRITICAL] Broken SQL `INSERT` in `else` branch of `api/save-questions.js` (Lines 207–221)**
   - `INSERT INTO rating_question (question_id, question_tag, question_text_en, question_text_ta, active, rating_grade, hospital_id, status) VALUES ($1, $2, $3, 1, $4, $5, 'Active')` specifies **8 columns** and **7 values** (`$4` maps `tamilLabel` into `active` integer position, `'Active'` maps into `hospital_id` integer column). If an integer `question_id` does not exist in `rating_question`, the query will throw a PostgreSQL error and roll back the entire transaction!
2. **[HIGH] `ratings` table lacks `submission_id`; `get-responses.js` groups ratings by `patient_id` (Lines 130–141, 179)**
   - `api/submit-feedback.js` inserts into `ratings (question_id, feedback_form_id, hospital_id, patient_id, rating)` (where `feedback_form_id` is `formId = 1`), while `api/get-responses.js` fetches `WHERE r.patient_id = ANY($1::int[])` and attaches **all historical ratings of that `patient_id`** to every submission by that patient. Repeat visits by the same UHID mix old and new ratings.
3. **[HIGH] `api/submit-feedback.js` silently ignores `why_choose_us` (`referral` table) and `op_date` (Lines 100–185, 315–335)**
   - Frontend sends `why_choose_us` and `op_date` in `submit-feedback`, while `api/submit-feedback.js` never inserts into the `referral` table or saves `op_date` into `patient.op_date`. Conversely, `get-responses.js` lines 244–248 return hardcoded `whyChooseUs: ['Hospital Reputation', 'Doctor Recommendation', 'Friends / Relatives']` instead of reading `referral`!
4. **[MEDIUM] Hardcoded fallback IDs in SQL & `LIMIT 3` truncation (`api/get-questions.js` Lines 115, 163–165)**
   - Fallback SQL filters `OR question_id IN (30,31,32,33,34,35)` and `OR yesno_question_id IN (40,41,42,1,2,3) ... LIMIT 3` — can leak Hospital 1's questions into newly added Hospital 4+ if unmapped, or cut off >3 custom Yes/No questions when `feedback_form_yesno_question` is empty.
5. **[MEDIUM] `api/submit-feedback.js` lines 234–249 & 293–305 hardcode fallback `question_id` 30–35 & `yesno_question_id` 40–42**
   - Violates foreign key constraints on fresh hospitals/schemas if IDs 30–35 or 40–42 do not exist.
6. **[MEDIUM] `api/get-patient.js` (Line 13) uses `parseInt(hospital_id)` instead of `resolveHospitalId` and fails for alphanumeric codes (`apl-8092`)**
   - `parseInt('apl-8092', 10)` evaluates to `NaN`, causing `$2` to be `NaN` and failing SQL `integer` binding when URL uses `?hospital_id=apl-8092`! (Currently `App.tsx:935` falls back to `'1'` when numeric, masking it only partially.)

### B. Missing / Silent Error Handling & False Success Responses
7. **[HIGH] DB failures return HTTP `200 { success: true }` in `api/submit-feedback.js` (Lines 350–357), `api/save-branding.js` (Lines 114–135), and `api/save-questions.js` (Lines 319–338)**
   - When PostgreSQL fails (missing env vars, constraint error, connection timeout), the catch block returns HTTP `200` with `success: true` and fallback messages, causing the UI to display *"saved successfully"* even though PostgreSQL rejected the write!
8. **[MEDIUM] `api/get-responses.js` catch block (Lines 278–316) serves static `FALLBACK_RESPONSES` on any DB error**
   - Masks real database failures from admins and makes it look like live database data (`200 OK`) when the DB is actually down or misconfigured.
9. **[MEDIUM] ~40+ silent empty `catch (e) {}` blocks** across `AdminDashboard.tsx` (lines 520–4879), `App.tsx`, `api/get-questions.js:199`, `api/get-responses.js:96`.
   - Note: Inline `CREATE TABLE IF NOT EXISTS complaint_review` runs inside `get-responses.js:84` and `save-office-use.js:134` with empty error catches on every API call instead of relying on schema migrations.
10. **[MEDIUM] Missing `401`/`403` expired-session handling in `AdminDashboard.tsx` & `App.tsx` submit**
    - If an admin's JWT expires while `AdminDashboard` is open, failed `401` calls fall back silently to `localStorage`/`REAL_DB_RESPONSES` instead of prompting the admin to re-authenticate.

### C. Static Patient Datasets & Hardcoded Questions (Massive Bundle Bloat & Mock Risk)
11. **[HIGH] 847 KB static patient dataset in `frontend_source/src/app/real_db_data.ts` (26,675 lines) & 841 KB in `api/_lib/fallback_data.js`**
    - Embedded directly in the compiled browser JS bundle (`dist/assets/index-BFPCIgv3.js` is **1.31 MB**!).
    - **Privacy & Integrity Risk:** Real/sample patient names, phone numbers, emails, and addresses from `REAL_DB_RESPONSES` are shipped to every visitor's browser in the public JS bundle and used as fallback in `AdminDashboard.tsx` when API calls fail.
12. **[MEDIUM] Hardcoded question & department maps duplicated in both backend and frontend**
    - `FALLBACK_QUESTIONS_BY_HOSPITAL`, `FALLBACK_YESNO_BY_HOSPITAL`, `FALLBACK_DEPTS_BY_HOSPITAL` in `api/get-questions.js` (lines 13–64)
    - `REAL_DB_QUESTIONS`, `REAL_DB_YESNO`, `REAL_DB_DEPARTMENTS`, `REAL_DB_QUESTIONS_BY_HOSPITAL`, `REAL_DB_YESNO_BY_HOSPITAL`, `REAL_DB_DEPARTMENTS_BY_HOSPITAL` in `real_db_data.ts`.

### D. Hardcoded Hospital IDs, Codes & Hospital Metadata
13. **[HIGH] Hardcoded 3-hospital mappings (`1` / `apl-8092`, `2` / `cmc-4719`, `3` / `gov-3185`) prevent dynamic multi-hospital scaling**
    - Duplicated across:
      - `api/get-questions.js` (`resolveHospitalId`), `api/get-responses.js` (`resolveHospitalId`, `DEFAULT_HOSPITALS`), `api/login-ajax.js` (`resolveHospitalId`), `api/save-branding.js` (`resolveHospitalId`), `api/save-questions.js` (`resolveHospitalId`), `api/submit-feedback.js` (lines 104–112).
      - `App.tsx` (`resolveHospital` lines 603–633, lines 142–146, 1740, 1992, 2219, hardcoded branding fallback lines 161–167 & 2005–2015).
      - `AdminDashboard.tsx` (`DEFAULT_HOSPITAL_BRANDING` lines 477–499, `getEffectiveHospitalId` lines 530–550, `filterResponsesByHospital` lines 501–514).
      - `HospitalSelection.tsx` (`getHospitalCode` lines 183–185, hardcoded fallback hospitals lines 85–107).
      - `export.service.ts:30` and `printService.ts:6` default parameter `'Apollo Healthcare Center'`.
    - **Impact:** Any Hospital #4 added to the `hospital` table cannot be resolved by `App.tsx`'s `resolveHospital()` (returns `null`) and cannot be opened!

### E. Hardcoded Values & Credentials Check
14. **[INFO — Resolved in prior phase]** Hardcoded admin passwords (`Apollo@Admin8092`, `City@Admin4719`, `Govt@Admin3185`, `Super@Admin2026`, `Admin@123`) and hardcoded Supabase DB credentials (`Avaneesh4084@`) were already removed from `api/` and `frontend_source/src/`.
15. **[LOW] Hardcoded `pincodeData` / `locationDatabase` / `cityStateMap` in `App.tsx` (Lines 289–460)** and **simulated OTP verification** in `App.tsx` (mobile/email OTP checks UI state locally without server SMS/email OTP delivery).
16. **[LOW] Hardcoded `feedback_form_id: 1`** in `App.tsx:1480` when submitting feedback for all hospitals (should use the active form ID returned by `/api/get-questions`).

### F. Duplicate Files, Duplicate Logic & Unused Components
17. **[MEDIUM] Duplicate static build folders (`frontend/` and `public/`)** + root wrapper `sync-frontend.js`
    - `frontend_source/sync-dist.js` writes identical build output to both `frontend/` and `public/`, though `vercel.json` only serves `public/`.
18. **[MEDIUM] Unused `OfficeUseModal.tsx` vs inline modal in `AdminDashboard.tsx`**
    - `AdminDashboard.tsx` imports `OfficeUseModal` (line 7) and `AdminHeader`/`AdminSidebar`, yet renders an **entire duplicate inline JSX modal** for Office Use (lines 4634–4890) instead of using `<OfficeUseModal />`.
19. **[MEDIUM] Duplicate TypeScript interfaces**
    - `App.tsx` (lines 80, 115) and `AdminDashboard.tsx` (lines 40, 48, 59, 92) re-declare `BrandingSettings`, `Question`, `FeedbackResponse`, and `OfficeUse` even though `AdminDashboard.tsx` imports them from `../../types` on line 3! (And `App.tsx` has `// @ts-nocheck` on line 10 suppressing type errors.)
20. **[MEDIUM] Duplicate backend & frontend helpers**
    - `resolveHospitalId()` duplicated 6 times across `api/*.js`.
    - `parseMultipart()` duplicated 3 times across `api/save-branding.js`, `api/save-office-use.js`, `api/submit-feedback.js`.
    - `getApiUrl()` duplicated 9 times across `App.tsx`, `AdminDashboard.tsx`, `HospitalSelection.tsx` (referencing obsolete `.php` paths relying on `vercel.json` rewrites).
21. **[LOW] Unused frontend starter components & files (~50+ files)**
    - All ~47 files in `frontend_source/src/app/components/ui/` are unused by active pages.
    - `frontend_source/src/app/components/figma/ImageWithFallback.tsx` and `ToggleSwitch.tsx` are unused.
    - `frontend_source/src/services/api.service.ts` is unused (`AdminDashboard.tsx` does not import it).
    - `frontend_source/src/imports/pasted_text/` (6 design prompt files), `frontend_source/pnpm-lock.yaml`, `pnpm-workspace.yaml`, `ATTRIBUTIONS.md`, `default_shadcn_theme.css`, `guidelines/Guidelines.md`.
    - Root non-runtime docs/PDFs (`COMPREHENSIVE_PROJECT_REPORT_PROMPT.md`, `QA_TEST_REPORT_MATRIX_PROMPT.md`, `VISUAL_ASSETS_AND_IMAGE_PROMPTS.md`, `analysis_results.md`, `implementation_plan.md`, `HMS.pdf`, `FIXED_TEST_REFERENCES_SCREENSHOTS.pdf`, etc.) and unused root devDependencies (`puppeteer-core`, `pdf-lib`).

---

## 4. Risk Summary Matrix

| ID | Issue | Risk Level | Impact |
|---|---|---|---|
| #1 | `api/save-questions.js` 8-column / 7-value SQL `INSERT` bug | **CRITICAL** | Breaks Form Builder DB save on missing question ID |
| #2 | `ratings` linked by `patient_id` instead of `submission_id` | **HIGH** | Mixes ratings across multiple visits of the same patient |
| #3 | `why_choose_us` & `op_date` not saved; hardcoded `whyChooseUs` returned | **HIGH** | Patient referral & OP date data lost; fake referral tags shown |
| #7 | `submit-feedback`, `save-branding`, `save-questions` return HTTP `200` on DB error | **HIGH** | Silent data loss disguised as success toast |
| #11 | 847 KB `real_db_data.ts` + 841 KB `fallback_data.js` static patient PII | **HIGH** | 1.3 MB bundle bloat + patient PII exposed in public client JS |
| #13 | Hardcoded hospital IDs (`1,2,3`) & slugs across 10 files | **HIGH** | Blocks onboarding any new hospital from database |
| #4–#6 | Hardcoded ID SQL fallbacks, `LIMIT 3`, `get-patient.js` `parseInt` bug | **MEDIUM** | Breaks alphanumeric hospital lookups & >3 Yes/No questions |
| #8–#10 | Masked `get-responses` DB errors, 40+ empty `catch{}`, no `401` UI handler | **MEDIUM** | Difficult debugging & stale session UX |
| #17–#20 | Duplicate `OfficeUseModal`, duplicate types, `@ts-nocheck`, duplicate API helpers | **MEDIUM** | High maintenance burden & type-safety drift |
| #15–#16, #21 | Unused `components/ui/*`, `pasted_text/`, extra PDFs/lockfiles, hardcoded `form_id=1` | **LOW** | Repo clutter & build size |

---

## 5. Current Git Verification

- **HEAD Commit:** `8fb1f09585826c7ed46f5222f4029e5c92a8cb93` (`Remove unnecessary archive, scratch, and screenshots directories and update documentation`)
- **Backup Branch:** `backup/before-hms-corrections` created at `8fb1f09585826c7ed46f5222f4029e5c92a8cb93`
- **Status:** `main` working tree clean prior to creating `docs/` audit files.
