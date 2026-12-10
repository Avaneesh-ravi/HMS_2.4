# HMS V6.6 — Staging Database Initialization Report (`hms-v66-staging`)

**Date:** `2026-12-10`  
**Target Supabase Project:** `hms-v66-staging` (`iopespvwytxdkafajxjw`, region `ap-south-1`, PostgreSQL `17.12.0.002`)  
**Protected Production Project (Untouched):** `HMS` (`oeithmuipahqhaoznznd`)  
**Preview URL:** https://hms-2-4-git-staging-avaneesh-ravis-projects.vercel.app

---

## 1. Executive Summary & Checklist Status

| Step | Requirement | Status | Notes |
| :--- | :--- | :--- | :--- |
| 1 | Verify connected Supabase project ref before every DB operation | **PASS** | `get_project(id="iopespvwytxdkafajxjw")` verified `ACTIVE_HEALTHY`, `db.iopespvwytxdkafajxjw.supabase.co`, `ap-south-1` before every migration and SQL execution |
| 2 | Initialize 18 canonical tables from [database_schema.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_schema.sql) | **PASS** | Migration `hms_01_canonical_18_tables` created all 18 canonical tables + primary keys |
| 3 | Apply Phase 2A and Phase 2C migrations in order | **PASS** | Applied [database_migration_phase2a_ratings.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2a_ratings.sql) (`hms_03_phase2a_ratings_migration`), then [database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql) (`hms_04_phase2c_visits_and_departments`) |
| 4 | Add primary keys, foreign keys, unique constraints, indexes & sequences | **PASS** | Migration `hms_02_sequences_uniques_fks_indexes` + Phase 2A/2C (`18` PKs, `11` UNIQUE constraints, `36` FKs, `65` total indexes, `17` identity sequences) |
| 5 | Enable RLS on all tables & design backend-aligned policies | **PASS** | Migration `hms_05_rls_enable_and_policies` enabled RLS on all `18` tables, revoked `PUBLIC`/`anon`/`authenticated` grants, and created `backend_service_role_access` (`TO service_role`) |
| 6 | Seed synthetic, non-PII test data | **PASS** | Atomic `DO $$ ... END $$;` insert populated hospitals, departments, forms, EN/TA questions, synthetic bcrypt admins, synthetic patients (including repeat visits), submissions, ratings, yes/no answers, referrals, suggestions, appreciations & CAPA reviews |
| 7 | Never copy production patient records, hashes or credentials | **PASS** | Zero rows/hashes/emails copied from production or uploaded dump; fresh bcrypt hashes generated for `@example.invalid` synthetic accounts |
| 8 | Exclude obsolete tables `hospitals`, `patients`, `feedbacks` | **PASS** | Verified `to_regclass(...) IS NULL` for all 3 obsolete plural tables |
| 9 | Verify structure, constraints, sequences, RLS policies & record counts | **PASS** | Verified via `list_tables`, catalog queries, `pg_sequences`, `pg_policies`, and `get_advisors(type="security")` (`0` lints) |
| 10 | Verify Vercel Preview `DATABASE_URL` points to `iopespvwytxdkafajxjw` before testing | **BLOCKED** | `vercel-plugin_vercel` requires user sign-in (`list_plugin_accounts`); local `vercel whoami` has no stored credentials. Live Preview API & browser E2E tests are **NOT EXECUTED** |

---

## 2. Database Operations Executed (`iopespvwytxdkafajxjw` Only)

1. **`hms_01_canonical_18_tables` (`apply_migration`):**
   - Created all 18 canonical tables from [database_schema.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_schema.sql) with their `*_pkey` primary keys.
2. **`hms_02_sequences_uniques_fks_indexes` (`apply_migration`):**
   - Added `GENERATED ALWAYS AS IDENTITY` sequences (`START WITH 1 INCREMENT BY 1`) on all `17` integer/bigint primary-key tables (`device_binding` uses `VARCHAR(100)` PK without sequence).
   - Added `11` canonical `UNIQUE` constraints (`uq_department_department_code`, `uq_feedback_form_rating_question_feedback_form_id`, `uq_feedback_form_yesno_question_feedback_form_id`, `uq_hospital_admin_email`, `uq_hospital_admin_username`, `uq_hospital_hospital_code`, `uq_hospital_uq_hospital_slug`, `uq_patient_patient_uuid`, `uq_patient_uhid`, `uq_system_admin_email`, `uq_system_admin_username`).
   - Added `33` canonical btree indexes and `34` canonical `FOREIGN KEY` constraints.
3. **`hms_03_phase2a_ratings_migration` (`apply_migration`):**
   - Executed [database_migration_phase2a_ratings.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2a_ratings.sql): verified `ratings.submission_id` (`BIGINT NULL`), added `fk_ratings_submission` (`ON DELETE SET NULL ON UPDATE CASCADE`), and created `idx_ratings_submission_id`.
4. **`hms_04_phase2c_visits_and_departments` (`apply_migration`):**
   - Executed [database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql): verified per-visit OP/IP columns on `feedback_submission`, `referral.submission_id`, `fk_referral_submission`, `idx_referral_submission_id`, duplicate-active-department preflight check, and `idx_department_hospital_active_name_unique`.
5. **`hms_05_rls_enable_and_policies` (`apply_migration`):**
   - Inspected `api/_lib/db.js`, `api/_lib/auth.js`, all `api/*.js` handlers, and `frontend_source/src`: confirmed the frontend never connects directly to Supabase Data API (`0` Supabase JS client references) and all DB operations execute exclusively server-side through Vercel Node.js functions using `pg` (`DATABASE_URL`) with JWT session enforcement.
   - Enabled `ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY` on all `18` tables.
   - Revoked all table/sequence privileges from `PUBLIC`, `anon`, and `authenticated` (plus tightened `ALTER DEFAULT PRIVILEGES`), granting `postgres` and `service_role` access only.
   - Created explicit `backend_service_role_access` (`FOR ALL TO service_role USING (true) WITH CHECK (true)`) policies on all `18` tables while preserving default-deny isolation for `anon`/`authenticated`.
   - Ran `supabase_mcp:get_advisors(type="security")`: **`0` security lints (`{"result":{"lints":[]}}`)**.
6. **Synthetic Non-PII Seeding (`execute_sql`):**
   - Inserted isolated staging test data via an idempotent `DO $$ ... END $$;` block using `RETURNING ... INTO` variables (zero hardcoded PKs, zero production records or hashes):
     - **Hospitals (`3`):** `STG-HOSP-1` (`Staging Alpha Medical Center`, `Active`), `STG-HOSP-2` (`Staging Beta General Clinic`, `Active`), and `STG-HOSP-3` (`Staging Inactive Archive Clinic`, `Inactive` for inactive-exclusion testing).
     - **Departments (`7`):** Non-duplicate active departments across Hospital 1 (`Cardiology`, `Orthopedics`, `General Medicine`) and Hospital 2 (`Pediatrics`, `ENT`, `Emergency Care`), plus `1` inactive department (`Legacy Ward`, `STG1-LEGC`) in Hospital 1.
     - **Synthetic Admin Accounts (`3`):** `stg_admin_alpha` (Hospital 1), `stg_admin_beta` (Hospital 2), and `stg_superadmin` (`SUPER_ADMIN`), each with `@example.invalid` email and freshly generated staging-only `$2b$10$` bcrypt hashes.
     - **Forms & Bilingual Questions:** `2` `feedback_form` records, `9` EN/TA `rating_question` rows + form mappings, `6` EN/TA `yesno_question` rows + form mappings (`no`, `yes`, `both` trigger modes).
     - **Synthetic Patients, Repeat Visits & Audit Data:** `3` patients (`STG-UHID-1001`, `STG-UHID-1002`, `STG-UHID-2001`), `4` `feedback_submission` rows (including 2 distinct OP/IP visits for `STG-UHID-1001`), `19` `ratings` rows (`submission_id` populated), `12` `yesno_answer` rows, `4` `referral` rows (`submission_id` populated), `2` `suggestion` rows, `2` `appreciation` rows, `2` `complaint_review` CAPA rows, and `1` `device_binding` row.

---

## 3. Post-Initialization Database Verification Results (`iopespvwytxdkafajxjw`)

### 3.1 Tables, RLS, Policies & Record Counts

| Table | RLS Enabled | Policy Count | Row Count | Identity Sequence (`last_value`) |
| :--- | :---: | :---: | :---: | :--- |
| `public.appreciation` | `true` | `1` | `2` | `appreciation_appreciation_id_seq` (`2`) |
| `public.complaint_review` | `true` | `1` | `2` | `complaint_review_review_id_seq` (`2`) |
| `public.department` | `true` | `1` | `7` | `department_department_id_seq` (`7`) |
| `public.device_binding` | `true` | `1` | `1` | *(VARCHAR PK — no sequence)* |
| `public.feedback_form` | `true` | `1` | `2` | `feedback_form_feedback_form_id_seq` (`2`) |
| `public.feedback_form_rating_question` | `true` | `1` | `9` | `feedback_form_rating_question_id_seq` (`9`) |
| `public.feedback_form_yesno_question` | `true` | `1` | `6` | `feedback_form_yesno_question_id_seq` (`6`) |
| `public.feedback_submission` | `true` | `1` | `4` | `feedback_submission_submission_id_seq` (`4`) |
| `public.hospital` | `true` | `1` | `3` | `hospital_hospital_id_seq` (`3`) |
| `public.hospital_admin` | `true` | `1` | `2` | `hospital_admin_hospital_admin_id_seq` (`2`) |
| `public.patient` | `true` | `1` | `3` | `patient_patient_id_seq` (`3`) |
| `public.rating_question` | `true` | `1` | `9` | `rating_question_question_id_seq` (`9`) |
| `public.ratings` | `true` | `1` | `19` | `ratings_rating_id_seq` (`19`) |
| `public.referral` | `true` | `1` | `4` | `referral_referral_id_seq` (`4`) |
| `public.suggestion` | `true` | `1` | `2` | `suggestion_suggestion_id_seq` (`2`) |
| `public.system_admin` | `true` | `1` | `1` | `system_admin_admin_id_seq` (`1`) |
| `public.yesno_answer` | `true` | `1` | `12` | `yesno_answer_yesno_answer_id_seq` (`12`) |
| `public.yesno_question` | `true` | `1` | `6` | `yesno_question_yesno_question_id_seq` (`6`) |

### 3.2 Constraints, Indexes, Migrations & Obsolete Table Verification

| Check | Result |
| :--- | :--- |
| Primary keys (`contype = 'p'`) | **`18`** |
| Unique constraints (`contype = 'u'`) | **`11`** (including `uq_patient_uhid`) |
| Foreign keys (`contype = 'f'`) | **`36`** (including `fk_ratings_submission`, `fk_referral_submission`) |
| Total indexes (`pg_indexes` in `public`) | **`65`** (including `idx_ratings_submission_id`, `idx_referral_submission_id`, `idx_department_hospital_active_name_unique`) |
| Identity columns (`is_identity = 'YES'`) | **`17`** |
| `PUBLIC`/`anon`/`authenticated` table grants | **`0`** |
| Obsolete tables (`hospitals`, `patients`, `feedbacks`) | **`0`** (all absent: `to_regclass(...) IS NULL`) |
| Supabase Security Advisor (`get_advisors`) | **`0` lints** |

---

## 4. Vercel Preview & End-to-End Testing Status

- **Vercel Preview `DATABASE_URL` Verification (`Step 10`):** **BLOCKED** — `vercel-plugin_vercel` is waiting for user sign-in, and local `vercel whoami` has no cached authentication.
- **API & Browser Verification:** **NOT EXECUTED** — per your instructions, API and browser tests are withheld until Vercel Preview `DATABASE_URL` is directly verified to target `iopespvwytxdkafajxjw` (`hms-v66-staging`) rather than production (`oeithmuipahqhaoznznd`).
- **Workspace / Git Status:** Zero application source files modified, zero commits or pushes created, zero production database or production Vercel changes made.
