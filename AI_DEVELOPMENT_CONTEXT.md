# AI Development Context — HMS Patient Feedback & Analytics Platform

This document provides the architectural context, hard constraints, coding conventions, and prompt guidelines for AI coding assistants (such as **Google Antigravity IDE**) working on this repository.

---

## 1. System Architecture & Runtime Flow

- **Frontend**: Single Page Application (SPA) built with **React 18, TypeScript, Tailwind CSS v4, Vite 6** inside `frontend_source/`.
- **Compiled Output**: Running `npm run build` at repo root runs `vite build` inside `frontend_source/` and executes `frontend_source/sync-dist.js`, which cleans old hashed assets and copies `dist/` to both `frontend/` and `public/`. **Never edit `public/` or `frontend/` directly** — always edit `frontend_source/src/` and rebuild.
- **Backend**: Node.js (ESM) Serverless Functions inside `api/*.js`, hosted on **Vercel** (`vercel.json` rewrites `/api/*` and legacy `/api/backend/*/*.php` paths to `/api/*.js`).
- **Database**: **Supabase PostgreSQL** connected via `pg.Pool` in `api/_lib/db.js`.

```plaintext
Browser (public/index.html)
  ├── Patient Flow (Public / Portal JWT)
  │     ├── GET  /api/get-hospitals
  │     ├── GET  /api/get-questions
  │     ├── GET  /api/get-patient
  │     └── POST /api/submit-feedback
  └── Admin Flow (Admin JWT via HttpOnly Cookie + Bearer Header)
        ├── POST /api/login-ajax          (DB-only bcrypt auth -> Portal + Admin JWT)
        ├── GET  /api/login-ajax?action=session
        ├── GET  /api/get-responses
        ├── POST /api/save-questions
        ├── POST /api/save-branding
        └── POST /api/save-office-use
```

---

## 2. Critical Engineering Invariants (Do Not Break)

### A. Vercel Hobby 12-Serverless-Function Limit
- Vercel Hobby allows **at most 12** serverless functions per deployment.
- `api/` currently contains **9** handler files.
- **Rule**: Put all shared backend utilities (`db.js`, `auth.js`, `store.js`, `fallback_data.js`) inside `api/_lib/` (underscore prefix prevents Vercel from counting them as routes). Combine sub-actions via query params (like `?action=session|logout|logout-admin` in `api/login-ajax.js`) rather than creating extra `.js` files in `api/`.

### B. Authentication & Security Boundaries
- **Zero Hardcoded Credentials**: Never add plaintext passwords, fallback secret strings, or `validCredentials` arrays to frontend (`App.tsx`, `HospitalSelection.tsx`) or backend (`api/login-ajax.js`, `api/_lib/db.js`).
- **DB-Only Auth**: `api/login-ajax.js` authenticates strictly against `hospital_admin` and `system_admin` tables using `bcryptjs` (upgrading legacy SHA-256 hashes to bcrypt on login).
- **Two Scopes of JWT**:
  - `scope: 'portal'` (`hms_portal_token` cookie): Unlocks the hospital's patient feedback form after hospital login.
  - `scope: 'admin'` (`hms_admin_token` cookie + `Authorization: Bearer`): Required by `requireAdminAuth()` in `api/_lib/auth.js` for `/api/get-responses`, `/api/save-questions`, `/api/save-branding`, and `/api/save-office-use`.
- **Patient Form Admin Lock**:
  - Do **not** display a Logout button on the patient feedback form header (patients could tap it accidentally).
  - Clicking **Admin Panel** on the patient form must always require fresh admin credentials.
  - Clicking **Back to Form** inside `AdminDashboard.tsx` must clear `hms_admin_token` (`POST /api/login-ajax?action=logout-admin`) while preserving `hms_portal_token`.

### C. Multi-Hospital Data Isolation
- Hospitals resolve to integer IDs (`1` = Apollo / `apl-8092`, `2` = City Medical / `cmc-4719`, `3` = Government / `gov-3185`) via `resolveHospitalId()` in backend handlers and `getEffectiveHospitalId()` in `AdminDashboard.tsx`.
- Every `hospital_admin` JWT is locked to its `hospital_id`; only `SUPER_ADMIN` (`system_admin`) can access across hospitals.
- Client `localStorage` keys for custom branding/questions/departments are namespaced per hospital (`hms_questions_hospital_${hid}`, `hms_yesno_hospital_${hid}`, `hms_branding_hospital_${hid}`, etc.).

### D. Form Builder & Database Schema Conventions
- **Rating Questions (`rating_question.rating_grade`)**: Encodes both rating mode and card background color using pipe format: `emoji|#fef3c7` or `star|#f0fdfa`. APIs return both `cardColor` and `backgroundColor`.
- **Yes/No Questions (`yesno_question.describe_issue_trigger`)**: Valid values are `'no'`, `'yes'`, `'both'`, `'never'`. Both `api/save-questions.js` and `api/get-questions.js` must persist and map `describeIssueTrigger`.
- **Patient Upsert**: `api/submit-feedback.js` uses `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE ...` on `patient.uhid`.
- **Active vs Unused Tables**: Always use singular tables (`hospital`, `patient`, `feedback_submission`). Never re-introduce plural legacy tables (`hospitals`, `patients`, `feedbacks`).

---

## 3. Coding Conventions

- **Backend (`api/*.js`)**: ES Modules (`"type": "module"` in root `package.json`), parameterized PostgreSQL queries (`$1`, `$2`, ... — never string-concatenate SQL inputs), explicit CORS + `Access-Control-Allow-Credentials: true` + `Authorization` header support.
- **Frontend (`frontend_source/src/`)**: TypeScript functional components, Lucide icons, `sonner` for toast alerts, bilingual `language === 'en' ? ... : ...` strings for patient-facing UI.
- **Verification**: Always run `npm run build` at repo root after frontend changes so `public/` and `frontend/` stay synced with `frontend_source/dist/` before committing.

---

## 4. Recommended Prompts for Future AI Tasks

- **Adding a new admin API action**:
  > *"Add a new action to an existing endpoint in `api/` (do not exceed 12 total files in `api/`). Protect it with `requireAdminAuth(req, res, hospitalId)` from `api/_lib/auth.js`, use parameterized SQL via `api/_lib/db.js`, and pass `Authorization: Bearer` + `credentials: 'include'` from `AdminDashboard.tsx`."*
- **Modifying the Feedback Form or Form Builder**:
  > *"Update `frontend_source/src/app/App.tsx` and `AdminDashboard.tsx`, keeping EN/TA bilingual labels, hospital-scoped `localStorage` keys, `rating_grade` (`mode|color`), and `describe_issue_trigger` intact. Run `npm run build` afterward to sync `public/` and `frontend/`."*
- **Database changes**:
  > *"Modify `database_schema.sql` and provide an idempotent PostgreSQL migration script for Supabase. Keep RLS enabled without `anon` policies, and ensure `api/submit-feedback.js` and `api/get-responses.js` match the exact column names."*
