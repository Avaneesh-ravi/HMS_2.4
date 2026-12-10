# HMS V6.6 — Phase 3 Live PostgreSQL Integration Test Plan

**Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4` (`C:\xampp\htdocs\HMS_V6.6\`)  
**Target Supabase Project:** `HMS` (`oeithmuipahqhaoznznd`, region `ap-northeast-1`, PostgreSQL `17.6.1.147`)  
**Scope:** Pre-execution review, project/connection confirmation, safe read-only verification executed so far, and detailed Phase 3 test plan (**zero write tests executed yet; awaiting explicit approval**).

---

## 1. Review of Phase 2C & Phase 2D Baseline Reports

Reviewed:
- [docs/PHASE_2C_FINAL_INDEPENDENT_REVIEW.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2C_FINAL_INDEPENDENT_REVIEW.md) — Approved for Phase 2D with explicit condition that live PostgreSQL integration and staging migrations remain `NOT VERIFIED` locally (`25/25` mocked tests).
- [docs/PHASE_2D_IMPLEMENTATION_REPORT.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2D_IMPLEMENTATION_REPORT.md) & [docs/PHASE_2D_TEST_REPORT.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/PHASE_2D_TEST_REPORT.md) — Consolidated shared types, strict TypeScript (`"strict": true`, `0` errors), centralized [api.service.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/api.service.ts), consolidated [OfficeUseModal.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/admin/OfficeUseModal.tsx), explicit CORS allowlist in [api/_lib/auth.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/auth.js), removed warm cache reads in [api/get-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-questions.js), removed runtime DDL in [api/save-office-use.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-office-use.js), and reached **`28/28` mocked unit/handler tests** + `13/13` API syntax checks + `9` Vercel routes (`<= 12`).
- **Remaining Gap Confirmed:** All `28` automated tests in [tests/hms.test.mjs](file:///c:/xampp/htdocs/HMS_V6.6/tests/hms.test.mjs) mock `api/_lib/db.js` and `document`; zero live PostgreSQL queries had been executed by the API handlers prior to Phase 3.

---

## 2. Supabase Project & Application Connection Confirmation

Inspected active Supabase projects and repository database configuration ([api/_lib/db.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/db.js), [.env.example](file:///c:/xampp/htdocs/HMS_V6.6/.env.example), [vercel.json](file:///c:/xampp/htdocs/HMS_V6.6/vercel.json)):

| Supabase Project | Project Ref | Region | Status | Tables (`public`) | Assessment |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`HMS`** | `oeithmuipahqhaoznznd` | `ap-northeast-1` | `ACTIVE_HEALTHY` (PG `17.6.1.147`) | **`18` canonical tables** (`173` submissions, `136` patients, `3` hospitals) | **Correct active project** — matches [.env.example](file:///c:/xampp/htdocs/HMS_V6.6/.env.example) (`aws-0-ap-northeast-1.pooler.supabase.com`) and removed legacy plural tables. |
| `hms-v66-staging` | `iopespvwytxdkafajxjw` | `ap-south-1` | `ACTIVE_HEALTHY` (PG `17.12.0.002`) | **`0` tables** | Empty newly created project (`created_at: 2026-12-10`); cannot run integration tests until schema/seed are loaded. |
| `Ledger` | `khbtcnqnutadocmnnbrm` | `ap-south-1` | `INACTIVE` | — | Unrelated project. |

### Connection Findings
1. **Local Environment (`C:\xampp\htdocs\HMS_V6.6\`):** `.env` does **not** exist and `DATABASE_URL`, `DB_HOST`, `DB_PASS`, and `JWT_SECRET` are all unset (`False`). Running Node API handlers locally against PostgreSQL requires temporarily providing connection credentials pointing specifically to `oeithmuipahqhaoznznd` (`ap-northeast-1`) — or loading schema into `hms-v66-staging` (`iopespvwytxdkafajxjw`) if isolated staging writes are preferred.
2. **Vercel Production (`hms-2-4.vercel.app`):** [api/_lib/db.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/db.js#L8-L47) reads `process.env.DATABASE_URL` (or `DB_HOST`/`DB_PORT`/`DB_NAME`/`DB_USER`/`DB_PASS`) with `ssl: { rejectUnauthorized: false }`. Because Vercel project environment variables are hosted remotely in Vercel Dashboard, confirm in Vercel that `hms-2-4` points to `oeithmuipahqhaoznznd` (not `iopespvwytxdkafajxjw` or `khbtcnqnutadocmnnbrm`).

---

## 3. Live Database Schema & API Review (Critical Pre-Test Findings)

Inspecting live `HMS` (`oeithmuipahqhaoznznd`) alongside `api/*.js` revealed **5 critical live-environment facts** that directly govern what Phase 3 can and cannot test without running migrations:

### 3.1 Unapplied Phase 2A / Phase 2C Schema Columns (Pre-Migration Mode Active)
In live `oeithmuipahqhaoznznd`:
- `public.ratings` has **no** `submission_id` column (`database_migration_phase2a_ratings.sql` not yet applied).
- `public.feedback_submission` has **no** `visit_type`, `op_no`, `op_date`, `ip_no`, `admission_date`, or `discharge_date` columns (`database_migration_phase2c_visits_and_departments.sql` not yet applied).
- `public.referral` has **no** `submission_id` column.
- **API Behavior:** Both [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L131-L150) and [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js#L62-L81) probe `information_schema.columns` dynamically (`hasRatingsSubmissionId = false`, `hasSubVisitCols = false`, `hasRefSubId = false`), so they execute their **pre-migration fallback SQL paths** cleanly. Because Phase 3 rules prohibit running migrations or altering the schema, **post-migration repeat-visit isolation tests remain deferred (`BLOCKED` on unapplied migrations)** while pre-migration paths can be tested.

### 3.2 Out-of-Sync Sequences Discovered via `pg_sequences` (**BLOCKER for Referral Writes**)
Read-only comparison of `pg_sequences.last_value` vs `MAX(id)` on `oeithmuipahqhaoznznd` showed:
- **`public.referral`:** `MAX(referral_id) = 34`, but `referral_referral_id_seq.last_value` is **`null`** (sequence unused since creation; next `INSERT` will try `referral_id = 1` and fail with `23505 duplicate key` on `referral_pkey`).
- **Also `last_value = null`:** `feedback_form_feedback_form_id_seq` (`MAX = 6`), `hospital_hospital_id_seq` (`MAX = 3`), `hospital_admin_hospital_admin_id_seq` (`MAX = 3`), `system_admin_admin_id_seq` (`MAX = 1`).
- **Sequences Confirmed In Sync:** `appreciation` (`34`), `complaint_review` (`36`), `department` (`93` >= `92`), `feedback_form_rating_question` (`1226`), `feedback_form_yesno_question` (`454`), `feedback_submission` (`178`), `patient` (`187`), `rating_question` (`85`), `ratings` (`1094`), `suggestion` (`47`), `yesno_answer` (`493`), `yesno_question` (`78`).
- **Test Impact:** `submit-feedback` payloads containing `why_choose_us` (which writes to `referral` at [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L457)) are **expected to fail with PostgreSQL `23505` rollback** on `oeithmuipahqhaoznznd` until `referral_referral_id_seq` is synced via `setval(...)`!

### 3.3 Global Unique Constraint on `department.department_code`
Live `pg_constraint` on `public.department` enforces `uq_department_department_code UNIQUE (department_code)` **globally across all hospitals** (not scoped by `hospital_id`):
- Hospital `2` currently owns `department_code = 'OPD / OUTP'` (`department_id = 73`), Hospital `3` owns `'IPD / INPA'` (`department_id = 84`), Hospital `2` owns `'NEUROLOGY'` (`64`), and Hospital `1` owns `'PEDIATRICS'` (`25`).
- In [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L221) and [api/save-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-questions.js#L109), new departments derive `department_code` from `trimmed.substring(0, 10).toUpperCase()`. Submitting `'OPD / Outpatient'` for Hospital `1` or `'General Care'` for two hospitals without a unique suffix would violate `uq_department_department_code`. All Phase 3 synthetic departments must use unique `PHASE3_...` prefixes.

### 3.4 Existing Active Duplicate Department Conflict (Hospital `1`)
Live read-only check found **1 active duplicate pair** in `public.department`:
- `hospital_id = 1`, `normalized_name = 'neurology'`, `cnt = 2` (`department_id = 14` and `department_id = 15`, both `is_active = true`, `department_code = null`).
- This confirms `database_migration_phase2c_visits_and_departments.sql` preflight will intentionally halt if executed before reconciling those two rows.

### 3.5 Legacy SHA-256 Auto-Upgrade in `hospital_admin`
Read-only check of password hash formats on `oeithmuipahqhaoznznd`:
- `hospital_admin` (`id = 1, 2, 3`, all `status = 'Active'`): **`sha256_legacy`** (64-hex hashes).
- `system_admin` (`id = 1`, `username = 'admin'`, `role = 'SUPER_ADMIN'`, `status = 'Active'`): **`bcrypt`**.
- [api/login-ajax.js](file:///c:/xampp/htdocs/HMS_V6.6/api/login-ajax.js#L190-L196) executes `UPDATE hospital_admin SET password_hash = $1, updated_at = NOW()` when a `sha256_legacy` account logs in successfully. **To preserve all existing records untouched, Phase 3 must NOT log in as `hospital_admin` IDs `1..3` unless explicitly authorized** (use `system_admin` for zero-mutation auth verification, or invalid-password negative checks).

---

## 4. Safe Read-Only Checks Already Executed (`supabase_mcp`)

All checks below ran strictly via read-only `SELECT` queries against `HMS` (`oeithmuipahqhaoznznd`) and modified **zero** rows or schema objects:

| Check ID | Scope | Executed Method | Result |
| :--- | :--- | :--- | :--- |
| **RO-01** | Canonical 18 tables exist & 3 legacy plural tables removed | Live `information_schema.tables` | **PASS** — `18` canonical tables present (`feedbacks`, `patients`, `hospitals` gone). |
| **RO-02** | Foreign-key referential integrity across all live rows | Live `LEFT JOIN` orphan scan across `feedback_submission`, `patient`, `hospital`, `department`, `ratings`, `complaint_review`, `suggestion`, `appreciation`, `yesno_answer`, `referral` | **PASS** — `0` orphan rows across all `9` FK/logical relationships. |
| **RO-03** | Active hospital & form/department baseline | Live aggregate query on `hospital`, `feedback_form`, `department`, `hospital_admin` | **PASS** — `3` active hospitals (`ABC1`, `CIT2`, `GOV3`), `2` active forms per hospital, `21` active / `17` inactive departments across 3 hospitals. |
| **RO-04** | Multi-visit baseline & sequence health | Live aggregate + `pg_sequences` check | **PASS (Diagnostic)** — Confirmed `16` multi-visit patients (`54` submissions) on pre-migration schema, and identified `referral_referral_id_seq` + 4 catalog sequences at `null`. |
| **RO-05** | Duplicate active department audit | Grouping `(hospital_id, LOWER(TRIM(department_name))) WHERE COALESCE(is_active, true) = true` | **PASS (Diagnostic)** — Found `hospital_id = 1, neurology` (`department_id = 14, 15`). |
| **RO-06** | Schema capability flags parity | Live `information_schema.columns` vs `submit-feedback.js` & `get-responses.js` | **PASS** — Confirmed Phase 2A/2C columns are absent (`hasRatingsSubmissionId=false`, `hasSubVisitCols=false`, `hasRefSubId=false`). |

---

## 5. Planned Phase 3 Integration Test Suite

### Group A — Safe Read-Only API Handler Tests (Zero DB Writes)
*(Can run immediately once read-only `.env` / `DATABASE_URL` pointing to `oeithmuipahqhaoznznd` is supplied; requires zero database writes.)*

| Test ID | Endpoint / Module | Scenario & Assertions | DB Mutation |
| :--- | :--- | :--- | :--- |
| **P3-RO-01** | `GET /api/get-hospitals` | Returns HTTP `200`, `hospitals.length === 3`, fields `hospitalId`, `hospitalCode`, `slug`, `name`, `status = 'Active'`. | None |
| **P3-RO-02** | `GET /api/get-questions` | Resolves Hospitals `1`, `2`, `3` by numeric ID, `slug`, and `hospital_code`; returns real active `rating_question`, `yesno_question` (including `describe_issue_trigger`), and `department` lists; rejects nonexistent/inactive ID (`99999`) with HTTP `400`. | None |
| **P3-RO-03** | `POST /api/login-ajax` (Negative + Session) | Rejects missing credentials (`400`), wrong password (`401`), nonexistent hospital (`401`), and cross-hospital admin mismatch (`401`); `GET ?action=session` without token returns `adminAuthenticated: false`. | None |
| **P3-RO-04** | `POST /api/login-ajax` (`SUPER_ADMIN`) | Authentic `system_admin` (`bcrypt`) login returns HTTP `200`, valid JWTs (`portal` + `admin`), and triggers zero `UPDATE` (`needsUpgrade === false`). *(Requires super-admin credential only for live login, or tested via locally signed test JWT against `get-responses` / `get-patient`.)* | None |
| **P3-RO-05** | `GET /api/get-patient` | Unauthenticated returns `401`; non-super-admin Hospital `1` JWT requesting Hospital `2` returns `403`; Hospital `1` JWT with unknown UHID returns `{ success: false, message: 'Patient not found' }`; existing UHID returns matched demographics (`read-only`). | None |
| **P3-RO-06** | `GET /api/get-responses` | Unauthenticated returns `401`; Hospital `1` token querying Hospital `2` returns `403`; valid Hospital `1`/`2`/`3` queries return HTTP `200`, accurate hospital summary metrics, `ratings`, `yesno_answer`, `suggestion`, `appreciation`, `complaint_review`, `referral` without mixing `hospital_id`s. | None |
| **P3-RO-07** | `POST /api/save-office-use` (Auth/Guards Only) | Unauthenticated returns `401`; `GET` returns `405`; valid auth + nonexistent `submission_id = 999999` returns `404`; Hospital `1` token targeting a Hospital `2` `submission_id` returns `403`. | None |
| **P3-RO-08** | `POST /api/save-questions` & `save-branding` (Auth/Guards Only) | Unauthenticated returns `401`; invalid hospital returns `400`; cross-hospital admin token returns `403`. | None |

---

### Group B — Write Integration Tests Using Dedicated Synthetic Test Records (**AWAITING APPROVAL**)

> [!CAUTION]
> **NO WRITE TESTS HAVE BEEN EXECUTED.** All tests below create **dedicated synthetic records only** (prefixed `PHASE3_TEST_` with synthetic UHIDs such as `PHASE3-UHID-001` / `PHASE3-UHID-002`, synthetic department names `P3DEPT001`, etc.) **and never modify or delete existing hospital/patient/feedback/admin records**. Every test requires both: (1) explicit user approval, and (2) live PostgreSQL write access via `.env` (or approved SQL execution).
>
> **Cleanup Policy:** After recording verification evidence, only rows created during Phase 3 (`uhid LIKE 'PHASE3-%'`, `submission_id > 178`, `department_name LIKE 'P3DEPT%'`) should be cleaned up inside a controlled verification wrap-up **or** executed inside a `BEGIN; ... ROLLBACK;` test harness so `oeithmuipahqhaoznznd` returns to exact pre-test counts (`136` patients, `173` submissions).

| Test ID | Area Covered | Endpoint / Target Tables | Preconditions / Synthetic Inputs | Assertions & Notes |
| :--- | :--- | :--- | :--- | :--- |
| **P3-WR-01** | **Patient Creation & UHID Lookup** | `POST /api/submit-feedback` -> `GET /api/get-patient` (`patient`, `feedback_submission`) | Synthetic new UHID `PHASE3-UHID-001`, Hospital `1`, existing active Dept ID (`department_id = 1` Cardiology), OP visit (`PHASE3-OP-1`), **omit `why_choose_us`** (avoids `referral_referral_id_seq` blocker). | HTTP `200`, new `patient_id > 187`, `submission_id > 178` created, permanent demographics persisted; subsequent `get-patient?uhid=PHASE3-UHID-001` returns HTTP `200` with exact patient data; second `get-patient` lookup with Hospital `2` returns `'Patient not found'`. |
| **P3-WR-02** | **Patient Conflict Demographic Update vs Visit Preservation** | `POST /api/submit-feedback` (`patient`, `feedback_submission`) | Re-submit using `PHASE3-UHID-001` updating `city = 'Coimbatore Updated'`. | Confirms `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE` updates demographic field without creating duplicate `patient` rows; preserves `op_no`/`op_date` on `patient` cleanly on pre-migration schema. |
| **P3-WR-03** | **Department Assignment, Validation & Rollback Safety** | `POST /api/submit-feedback` (`department`, `feedback_submission`) | (a) Cross-hospital `department_id = 5` (Hospital `2`) submitted to Hospital `1` -> **`403`**.<br>(b) Inactive `department_id = 20` submitted to Hospital `1` -> **`400`**.<br>(c) Nonexistent `department_id = 99999` -> **`400`**.<br>(d) Synthetic named department `P3DEPT001` on Hospital `1` submitted twice concurrently (`Promise.all`) -> **`200`** with `pg_advisory_xact_lock` creating **exactly `1`** row. | Verifies zero partial `patient` or `feedback_submission` rows exist after any `400`/`403` `ROLLBACK` (transaction atomicity). Verifies concurrency guard without colliding on `uq_department_department_code`. |
| **P3-WR-04** | **Ratings, Yes/No, Suggestions & Appreciations** | `POST /api/submit-feedback` -> `GET /api/get-responses` (`ratings`, `yesno_answer`, `suggestion`, `appreciation`) | Synthetic UHID `PHASE3-UHID-002` submitting Hospital `1` active `rating_q_<id>`, `yesno_q_<id>` + `_text` remarks, `suggestions`, and `appreciations` array. | HTTP `200`; verifies exact rows in `ratings`, `yesno_answer` (with `remarks`), `suggestion`, and `appreciation`, all returned under the new `submission_id` in `get-responses`. |
| **P3-WR-05** | **Referral Persistence (`why_choose_us`)** | `POST /api/submit-feedback` (`referral`) | Synthetic UHID `PHASE3-UHID-003` with `why_choose_us: ['friendsRelatives', 'others']`, `why_other_text: 'Phase 3 Doctor Ref'`. | **CURRENTLY EXPECTED FAIL (`23505` duplicate PK -> HTTP `500` + `ROLLBACK`)** unless `referral_referral_id_seq` (`last_value = null`, `MAX = 34`) is synced first! Tests rollback atomicity now, and tests `referral` insertion once sequence sync is separately approved. |
| **P3-WR-06** | **Complaint Review / Office Use CAPA Workflow** | `POST /api/save-office-use` -> `GET /api/get-responses` (`complaint_review`, `feedback_submission`) | Target **only** synthetic `submission_id` created in `P3-WR-01`; POST corrective action, preventive action, review comments, incharge name with Hospital `1` JWT; then POST update a second time. | First POST inserts `complaint_review` row & sets `feedback_submission.status = 'Reviewed'`; second POST updates the same `complaint_review` row without duplicates; `get-responses` reflects `Reviewed` status & CAPA text. Cross-hospital token returns `403`. |
| **P3-WR-07** | **Rollback Safety on Simulated Failure** | `POST /api/submit-feedback` / `save-questions` / `save-branding` | Trigger intentional FK/constraint failure mid-transaction (e.g., invalid `feedback_form_id = 999999`). | Returns HTTP `500` safe generic JSON error (no SQL/credentials leaked); transaction `ROLLBACK` ensures `0` partial rows inserted in `patient` or `feedback_submission`. |
| **P3-WR-08** | **Admin Form Builder & Branding Isolation** *(Optional / Synthetic)* | `POST /api/save-questions`, `POST /api/save-branding` | **Caution:** Hospitals `1..3` have live configuration. Run only inside an **isolated DB rollback transaction** (`BEGIN; ... ROLLBACK;`) at SQL/handler level — **do not overwrite Hospital `1..3` live questions or branding** in `oeithmuipahqhaoznznd`! | Verifies `rating_question`, `yesno_question` (`describe_issue_trigger`), `feedback_form` settings, and `hospital` branding updates without leaving altered live config. |

### Group C — Deferred Post-Migration Integration Tests (**BLOCKED BY PHASE 3 NO-SCHEMA-CHANGE RULE**)

The following Phase 2A/2C features **cannot be tested live on `oeithmuipahqhaoznznd` right now** because migrations have not yet been applied and Phase 3 explicitly prohibits running migrations or altering schemas:
1. Per-submission `ratings.submission_id` isolation across repeat visits (`database_migration_phase2a_ratings.sql`).
2. Per-submission `feedback_submission` (`visit_type`, `op_no`, `op_date`, `ip_no`, `admission_date`, `discharge_date`) and `referral.submission_id` isolation across repeat visits (`database_migration_phase2c_visits_and_departments.sql`).
3. Enforcement of `idx_department_hospital_active_name_unique` (blocked until active duplicate `Neurology` IDs `14`/`15` in Hospital `1` are reconciled).

---

## 6. Readiness Checklist & Awaiting Approval

Before executing Group A (live Node handler read-only tests) and Group B (synthetic write tests):
1. **Confirm Target Project:** Confirm `oeithmuipahqhaoznznd` (`HMS`) is the desired Phase 3 target (or confirm whether you prefer seeding/using `hms-v66-staging` `iopespvwytxdkafajxjw` instead).
2. **Database Connection:** Provide temporary test DB credentials (`.env` / `DATABASE_URL` + `JWT_SECRET`) so the `api/*.js` Node handlers can execute directly against PostgreSQL, **or** approve executing Group B queries via SQL transaction rollback (`BEGIN; ... ROLLBACK;`).
3. **Sequence Notice (`referral_referral_id_seq`):** Note that without a separate approved sequence sync (`SELECT setval('public.referral_referral_id_seq', ...)`), `P3-WR-05` (`why_choose_us`) will cleanly demonstrate constraint failure + `ROLLBACK` rather than inserting a `referral` row.
4. **Explicit Write Approval:** Confirm which Group B write tests (`P3-WR-01` through `P3-WR-08`) you approve running with dedicated `PHASE3_TEST_` synthetic records (and whether rollback-only SQL or synthetic insert + targeted synthetic cleanup is preferred).

**Status:** Read-only assessment checks (`RO-01`–`RO-06`) completed cleanly. **Awaiting your approval before executing any write tests.**
