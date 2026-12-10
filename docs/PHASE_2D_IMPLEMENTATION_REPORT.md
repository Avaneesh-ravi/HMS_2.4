# HMS V6.6 — Phase 2D Implementation Report

**Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4`  
**Branch / Base Commit:** `main` @ `8fb1f09` (Backup branch: `backup/before-hms-corrections`)  
**Workspace:** `C:\xampp\htdocs\HMS_V6.6\`  
**Phase Scope:** Phase 2D Code Consolidation & Security Hardening only (Phase 2E NOT started; pending approval)

---

## 1. Executive Summary & Constraints Compliance

Phase 2D has been implemented incrementally in strict accordance with the correction plan ([HMS_CORRECTION_PLAN.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/HMS_CORRECTION_PLAN.md)) and audit findings ([FINAL_PROJECT_AUDIT.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/FINAL_PROJECT_AUDIT.md)), while preserving all Phase 2A, 2B, and 2C functionality:

- **No UI redesign or feature removals.**
- **No database schemas or migrations modified or executed.**
- **No git commit, push, deployment, or Phase 2E file deletions performed.**
- **All checks passed locally:** `npm test` (`28/28`), `tsc --noEmit` with `"strict": true` (`0` errors), API syntax (`13/13`), Vercel API route count (`9 <= 12`), production Vite build/sync (`0`), and PII/static scan (`0` hits).
- **Pending Live Database Verification:** Staging/live PostgreSQL tests remain **NOT VERIFIED** locally (`.env` / `DATABASE_URL` absent).

---

## 2. Incremental Implementation Groups & Files Modified

### Group 1 — Shared Types, Strict TypeScript & `getApiUrl()` Consolidation
| File | Changes Made | Reason |
|---|---|---|
| [frontend_source/src/types/feedback.types.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/types/feedback.types.ts) | Exported shared `HospitalOption`, `PatientInfo`, `FeedbackRatings`, `Appreciation`, `WhyChooseUs`; aligned `Question` (`ratingMode`, `cardColor`, `backgroundColor`) and `YesNoQuestionItem` (`describeIssueTrigger`, `describe_issue_trigger`). | Eliminate duplicate type definitions across `App.tsx`, `HospitalSelection.tsx`, and `AdminDashboard.tsx`. |
| [frontend_source/src/app/App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx) | Removed local `PatientInfo`, `FeedbackRatings`, `Question`, `YesNoQuestions`, `Appreciation`, `WhyChooseUs`, `BrandingSettings`, `SelectedHospital` declarations; imported from `../types`. | Single source of truth for frontend TypeScript interfaces. |
| [frontend_source/src/app/components/HospitalSelection.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/HospitalSelection.tsx) | Removed local `interface Hospital`; imported `HospitalOption` from `../../types`. | Eliminate duplicate hospital option type definition. |
| [frontend_source/src/services/export.service.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/export.service.ts#L149) | Guarded nullable `(yq.remarks \|\| []).length` at lines `149` and `304`. | Satisfy TypeScript `"strict": true` (`TS18048`) safely. |
| [frontend_source/src/app/components/AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx#L4220) | Added explicit type annotations for `list` arrays and `questionLabels: Record<string, string>` inside selected response detail modal. | Satisfy TypeScript `"strict": true` (`TS7034`, `TS7005`, `TS7053`). |
| [frontend_source/tsconfig.json](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/tsconfig.json#L14) | Changed `"strict": false` to `"strict": true`. | Confirmed zero type errors across the entire project under strict type checking. |

### Group 2 — `api.service.ts` Centralization Across Frontend
| File | Changes Made | Reason |
|---|---|---|
| [frontend_source/src/services/api.service.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/api.service.ts) | Added `getLegacyApiUrl()`, `getSessionAuthHeaders()`, `requestFirstAvailable()` (stops immediately on structured JSON HTTP `500` instead of double-hitting legacy `.php` rewrites on Vercel while keeping `404` XAMPP/Apache fallback), and centralized typed functions (`fetchHospitalsList`, `loginAccount`, `fetchSessionStatus`, `logoutAccount`, `fetchQuestionsConfig`, `fetchPatientLookup`, `submitFeedbackForm`, `fetchResponsesForHospital`, `saveQuestionsConfig`, `saveBrandingConfig`, `persistOfficeUseAction`); aligned `getEffectiveHospitalId()` to prioritize `hms_auth_hospital_id` / `ADMIN_HOSPITAL_ID`. | Remove `9` duplicate inline `getApiUrl()` functions and inline `fetch` retry loops while preserving exact payloads, headers, `401`/`403` checks, and legacy PHP fallback support. |
| [frontend_source/src/app/components/HospitalSelection.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/HospitalSelection.tsx) | Replaced inline `getApiUrl()` and `fetch` calls with `fetchHospitalsList(true)` and `loginAccount()`. | Centralize API transport and eliminate duplication. |
| [frontend_source/src/app/App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx) | Replaced all `getApiUrl()` definitions and `fetch` loops with `fetchHospitalsList`, `fetchSessionStatus`, `fetchQuestionsConfig`, `fetchPatientLookup`, `logoutAccount`, `submitFeedbackForm`, and `loginAccount` (preserving `res.status === 401 \|\| res.status === 403` cleanup). | Centralize API calls, preserve auth expiry UX, and prevent HTTP `500` double-POST on Vercel. |
| [frontend_source/src/app/components/AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx) | Replaced inline `getAuthHeaders`, inline `getEffectiveHospitalId`, and all `6` inline `getApiUrl()`/`fetch` loops with imports from `../../services` (`getEffectiveHospitalId`, `fetchResponsesForHospital`, `fetchQuestionsConfig`, `persistOfficeUseAction`, `saveBrandingConfig`, `saveQuestionsConfig`); added `401` expiry redirect to `persistDepartmentMutation`. | Remove duplicated fetch/auth helpers and make HTTP `401` handling consistent across every admin mutation. |

### Group 3 — Office Use Modal Consolidation
| File | Changes Made | Reason |
|---|---|---|
| [frontend_source/src/app/components/admin/OfficeUseModal.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/admin/OfficeUseModal.tsx) | Aligned modal header (`For Office Use Only`), backdrop click close (guarded by `!isSaving`), bilingual `Incharge Name / பொறுப்பாளர் பெயர்` field with neutral placeholder, and `Save & Mark Resolved` action button with loading spinner (`isSaving`). | Ensure feature-for-feature parity with the previous inline modal plus double-submit disabled protection. |
| [frontend_source/src/app/components/AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx) | Added `isSavingOfficeUse` state and replaced `~160` lines of duplicated inline modal JSX with `<OfficeUseModal />`. | Eliminate duplicate Office Use modal implementation and utilize the previously unused `OfficeUseModal` component. |

### Group 4 — Security Hardening & Empty Catch Review
| File | Changes Made | Reason |
|---|---|---|
| [api/_lib/auth.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/auth.js) | Added `isTrustedCorsOrigin(origin, req)` and `applyCorsHeaders(req, res, options)` allowing explicit trusted origins (`https://hms-2-4.vercel.app`, `VERCEL_URL`, `ALLOWED_ORIGINS`, localhost dev, and same-host requests) and setting `Vary: Origin`. Untrusted origins receive no `Access-Control-Allow-Origin` and no `Access-Control-Allow-Credentials: true`. | Prevent permissive origin reflection with credentials across serverless endpoints. |
| `api/get-hospitals.js`, `api/get-patient.js`, `api/get-questions.js`, `api/get-responses.js`, `api/login-ajax.js`, `api/save-branding.js`, `api/save-office-use.js`, `api/save-questions.js`, `api/submit-feedback.js` | Replaced ad-hoc `Access-Control-Allow-*` headers with `applyCorsHeaders(...)` (`allowCredentials: true` only on authenticated/session routes; `allowCredentials: false` on public endpoints), returning HTTP `403` on untrusted `OPTIONS` preflights. | Enforce uniform allowlist-based CORS across all 9 Vercel functions without adding new route files. |
| [api/get-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-questions.js) | Removed `SAVED_QUESTIONS_BY_HOSPITAL` warm-container cache read (`get-questions.js` now always queries PostgreSQL); updated department query (`line 138`) to `WHERE hospital_id = $1 AND COALESCE(is_active, true) = true`; added `console.warn` on invalid `form.departments` JSON. | Prevent stale warm-container caches from overriding DB updates and align active department filtering with other endpoints. |
| [api/save-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-questions.js) & [api/save-branding.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-branding.js) | Removed writes to `SAVED_QUESTIONS_BY_HOSPITAL` / `SAVED_BRANDING_BY_HOSPITAL` (`store.js`); added `console.warn` logging in `save-questions.js` & `submit-feedback.js` rollback/release fallback `catch` blocks. | Eliminate stale in-memory state drift and improve error observability. |
| [api/save-office-use.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-office-use.js) | Removed runtime DDL `CREATE TABLE IF NOT EXISTS complaint_review (...)` inside the write transaction. | Rely on `database_schema.sql` rather than executing schema DDL during normal request writes. |
| [frontend_source/src/app/App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx#L748) | Replaced misleading `// Mock send OTP` comments and `'OTP sent!'` toast copy with transparent client-side demo confirmation messaging (`Client Demo Check`). | Do not misrepresent client-side OTP confirmation UI as production SMS/email authentication, while avoiding breaking changes without SMS/email provider configuration. |
| [tests/hms.test.mjs](file:///c:/xampp/htdocs/HMS_V6.6/tests/hms.test.mjs#L1316) | Added Suite 7 (`3` new regression tests) covering CORS allowlist/untrusted rejection, `get-questions` cache bypass & `COALESCE(is_active, true) = true`, zero runtime DDL in `save-office-use.js`, `api.service.ts` HTTP `500` non-double-POST + `404` fallback, and strict consolidation checks. | Regression-proof all Phase 2D changes. |

---

## 3. Remaining Defects, Risks & Limitations

1. **Pending Live PostgreSQL Verification (`NOT VERIFIED`):** `.env` and `DATABASE_URL` are not present locally, so live database execution of all API handlers, `database_migration_phase2a_ratings.sql`, `database_migration_phase2c_visits_and_departments.sql`, `fk_referral_submission`, `pg_advisory_xact_lock`, and `idx_department_hospital_active_name_unique` remains unverified.
2. **Client-Side OTP Limitation (Documented — Non-Breaking):** Mobile and email OTP UI checks (`App.tsx:729-810`) remain client-side demo confirmation checks (`'111111'` prefill) rather than real SMS/email authentication. Production-grade OTP requires an external SMS/email gateway, server-side OTP storage (`otp_verification` table migration), and expiry/rate-limiting — intentionally deferred until approved.
3. **`api/get-questions.js` `form.departments` Fallback (`line 140`):** Retains backward-compatible JSON fallback if `department` table has `0` active rows while `feedback_form.departments` contains saved names; safe as long as `save-questions.js` syncs `department`.
4. **Empty Catch Blocks for Browser Storage (`localStorage`/`sessionStorage`):** Remaining silent `catch (e) {}` around `localStorage` / `sessionStorage` access in `App.tsx`, `AdminDashboard.tsx`, and `api.service.ts` are intentional browser quota/private-browsing guards.
5. **Phase 2E Pending Authorization:** Unused Radix UI components (`frontend_source/src/app/components/ui/`), unused npm dependencies, duplicate `frontend/` vs `public/` build directories, and documentation sync (`TOI_DOCUMENT.md`, `AI_DEVELOPMENT_CONTEXT.md`) have **not** been modified yet and await Phase 2E approval.

---

**Next Gate:** Phase 2D is complete and verified. Awaiting user review and explicit authorization before starting **Phase 2E (Hygiene & Docs Sync)**.
