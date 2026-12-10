# HMS V6.6 — Uploaded SQL File Inspection Report (Pre-Staging Initialization)

**Date:** `2026-12-10`  
**Permitted Target Database:** `hms-v66-staging` (`iopespvwytxdkafajxjw`, region `ap-south-1`, currently `0` tables)  
**Protected Production Database (Untouched):** `HMS` (`oeithmuipahqhaoznznd`)  
**Verdict:** **`NOT SUITABLE FOR STAGING AS-IS`** — Do **not** execute this file. Awaiting explicit approval for the clean synthetic staging initialization plan in Section 6.

---

## 1. Tables Found in the Uploaded SQL File

Although described in the prompt template as containing three tables, the actual SQL content provided is a **`pg_dump` (PostgreSQL `17.6`) full schema + data dump** containing **21 `CREATE TABLE IF NOT EXISTS "public".*` definitions** (`18` canonical tables + **`3` obsolete plural legacy tables**):

- **Canonical Tables (`18`):**
  `appreciation`, `complaint_review`, `department`, `device_binding`, `feedback_form`, `feedback_form_rating_question`, `feedback_form_yesno_question`, `feedback_submission`, `hospital`, `hospital_admin`, `patient`, `rating_question`, `ratings`, `referral`, `suggestion`, `system_admin`, `yesno_answer`, `yesno_question`.
- **Obsolete Plural Legacy Tables Present (`3` — MUST NOT BE RECREATED):**
  `public.feedbacks`, `public.hospitals`, `public.patients`.

---

## 2. Data, Record Counts & Schema Objects

### 2.1 `COPY ... FROM stdin;` Data Blocks Included
The dump embeds full production `COPY ... FROM stdin;` payloads across `21` tables (no `INSERT` statements are used), including:
- **Catalog / Admin:** `hospital` (`3` rows: IDs `1..3`), `department` (`38` rows across Hospitals `1..3`, including duplicate active `'Neurology'` IDs `14` & `15` in Hospital `1`), `hospital_admin` (`3` rows with production legacy SHA-256 `password_hash` values), `system_admin` (`1` row with production `SUPER_ADMIN` bcrypt hash), `device_binding` (`2` rows), `feedback_form` (`6` rows), `rating_question` (`85` rows), `yesno_question` (`57` rows), `feedback_form_rating_question` (`35` rows), `feedback_form_yesno_question` (`20` rows).
- **Patient / Feedback Data (Production Records):** `patient` (`136` rows), `feedback_submission` (`173` rows), `ratings` (production rating rows spanning IDs `1..1094`), `yesno_answer` (IDs `1..493`), `referral` (`34` rows, IDs `1..34`), `suggestion` (`47` rows, IDs `1..47`), `appreciation` (`34` rows, IDs `1..34`), `complaint_review` (`36` rows, IDs `1..36`).
- **Obsolete Legacy Table Data (`6` total rows):** `hospitals` (`3` rows), `patients` (`2` rows), `feedbacks` (`1` row).

### 2.2 Keys, Constraints, Indexes, Sequences & RLS
- **Primary Keys (`21`):** Every table defines a `PRIMARY KEY` constraint (`*_pkey`).
- **Identity / Sequences (`20`):** All tables except `device_binding` define `GENERATED ALWAYS AS IDENTITY` sequences (`ALTER TABLE ... ADD GENERATED ALWAYS AS IDENTITY`) plus `SELECT pg_catalog.setval(...)` resets (`20` total).
- **Unique Constraints (`12`):** Includes `uq_patient_uhid`, `uq_patient_patient_uuid`, `uq_department_department_code`, `uq_hospital_hospital_code`, `uq_hospital_uq_hospital_slug`, `uq_hospital_admin_email`, `uq_hospital_admin_username`, `uq_system_admin_email`, `uq_system_admin_username`, `uq_feedback_form_rating_question_feedback_form_id`, `uq_feedback_form_yesno_question_feedback_form_id`, and obsolete `uq_patients_mobile_number`.
- **Foreign Keys (`37` total):** `34` canonical foreign keys + **`3` legacy foreign keys** (`feedbacks_ibfk_1`, `feedbacks_ibfk_2`, `patients_ibfk_1`).
- **Indexes (`36` total):** `33` canonical btree indexes + **`3` obsolete legacy indexes** (`idx_feedbacks_hospital_id`, `idx_feedbacks_patient_id`, `idx_patients_hospital_id`).
- **RLS & Grants:**
  - Runs `ALTER TABLE ... ENABLE ROW LEVEL SECURITY;` on all `21` tables with **`0` `CREATE POLICY` statements** (default-deny for `anon`/`authenticated`).
  - Grants `ALL` on every table and sequence to `anon`, `authenticated`, and `service_role`, plus `ALTER DEFAULT PRIVILEGES ... GRANT ALL ... TO "anon", "authenticated", "service_role"`.

---

## 3. Suitability Assessment for Staging (`hms-v66-staging`)

**Verdict: `NOT SUITABLE` for direct execution on `hms-v66-staging` (`iopespvwytxdkafajxjw`).**

1. **Contains Real Patient & User PII (Violates Staging Rules):** The `patient`, `patients`, `appreciation`, `complaint_review`, and `suggestion` `COPY` blocks contain real personal names, phone numbers, email addresses, home street addresses, and production UHIDs. Importing them into `hms-v66-staging` violates `"Do not import real patient data"` and `"Use synthetic names and contact information only"`.
2. **Contains Production Admin Hashes & Device Bindings:** `hospital_admin`, `system_admin`, and `device_binding` contain production credential hashes and emails. Staging must use isolated synthetic credentials only.
3. **Recreates Obsolete Plural Legacy Tables:** Creates and populates `public.hospitals`, `public.patients`, and `public.feedbacks` (and their legacy FKs, indexes, and sequences).
4. **Incompatible With Supabase SQL Editor / MCP Runners:** Uses `psql`-only `COPY ... FROM stdin;` + `\.` data streams and superuser-only `SET session_replication_role = replica;` (`permission denied` for non-superuser `postgres` in Supabase SQL Editor).
5. **Pre-Migration Schema & Duplicate Department Blocker:** Re-introduces the `hospital_id = 1` active duplicate `'Neurology'` rows (`department_id` `14` & `15`), which will abort [database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql).

---

## 4. Comparison With HMS V6.6 Schema & Migrations

Compared against [database_schema.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_schema.sql), [database_migration_phase2a_ratings.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2a_ratings.sql), and [database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql):

- **Missing Tables:** None (`0` missing canonical tables — all `18` canonical tables are in the dump, though [database_schema.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_schema.sql) lacks the `IDENTITY` PK defaults, `UNIQUE` constraints, `FOREIGN KEY` constraints, indexes, and `ENABLE ROW LEVEL SECURITY` statements that the dump preserves).
- **Missing Columns, Constraints & Indexes in Uploaded Dump (Pre-Phase-2A / Pre-Phase-2C State):**
  1. `public.ratings.submission_id` (`BIGINT NULL`), `fk_ratings_submission`, and `idx_ratings_submission_id` are **missing** from the uploaded dump (requires Phase 2A migration).
  2. `public.feedback_submission` columns `visit_type`, `op_no`, `op_date`, `ip_no`, `admission_date`, `discharge_date` are **missing** from the uploaded dump (requires Phase 2C migration).
  3. `public.referral.submission_id` (`BIGINT NULL`), `fk_referral_submission`, and `idx_referral_submission_id` are **missing** from the uploaded dump (requires Phase 2C migration).
  4. `public.department` partial unique index `idx_department_hospital_active_name_unique` is **missing** from the uploaded dump (requires Phase 2C migration).

---

## 5. Destructive Statements, Obsolete Objects & Security Concerns

- **Destructive SQL Statements (`DROP` / `TRUNCATE` / `DELETE`):** **`0`** found anywhere in the uploaded SQL.
- **Obsolete Tables & Objects:** `public.hospitals`, `public.patients`, `public.feedbacks` (+ `feedbacks_id_seq`, `hospitals_id_seq`, `patients_id_seq`, `feedbacks_ibfk_1/2`, `patients_ibfk_1`, `uq_patients_mobile_number`, `idx_feedbacks_*`, `idx_patients_*`).
- **Security Concerns:**
  1. Broad `GRANT ALL ON TABLE` / `SEQUENCE` to `anon` and `authenticated` (mitigated only as long as RLS remains enabled with `0` permissive policies; best practice in staging is revoking unnecessary `anon`/`authenticated` privileges on internal/admin tables such as `hospital_admin`, `system_admin`, `patient`, `device_binding`).
  2. Production PII (`136` `patient` rows, `2` `patients` rows, feedback notes) and production admin hashes (`hospital_admin`, `system_admin`) embedded directly inside the SQL file.
  3. `SET row_security = off;` and `SET session_replication_role = replica;` (`pg_dump` directives).

---

## 6. Safe Staging Initialization Plan (`hms-v66-staging` / `iopespvwytxdkafajxjw` Only)

Upon your explicit approval (after verifying Vercel Preview `DATABASE_URL` points to `iopespvwytxdkafajxjw` without exposing secrets), initialize `hms-v66-staging` cleanly in 4 steps without executing the uploaded dump or touching production (`oeithmuipahqhaoznznd`):

1. **Step 1 — Clean Canonical 18-Table DDL Bootstrap (`iopespvwytxdkafajxjw` only):**
   - Extract **only** the `18` canonical `CREATE TABLE` definitions, `GENERATED BY DEFAULT AS IDENTITY` (or `GENERATED ALWAYS AS IDENTITY`) PK sequences, `11` canonical `UNIQUE` constraints (including `uq_patient_uhid`), `34` canonical `FOREIGN KEY` constraints, `33` canonical indexes, and `ENABLE ROW LEVEL SECURITY` on all `18` tables.
   - Omit `public.hospitals`, `public.patients`, `public.feedbacks`, `SET session_replication_role`, all `COPY` production data, and avoid granting broad `anon`/`authenticated` privileges on admin/patient tables.
2. **Step 2 — Apply Phase 2A & Phase 2C Migrations in Order:**
   - Execute [database_migration_phase2a_ratings.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2a_ratings.sql) (`ratings.submission_id` + `fk_ratings_submission` + `idx_ratings_submission_id`).
   - Execute [database_migration_phase2c_visits_and_departments.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_phase2c_visits_and_departments.sql) (`feedback_submission` OP/IP visit columns + `referral.submission_id` + `fk_referral_submission` + `idx_referral_submission_id` + `idx_department_hospital_active_name_unique`).
3. **Step 3 — Seed 100% Synthetic Non-PII Staging Data:**
   - Insert synthetic active hospitals (e.g., `STG-HOSP-1` / `Staging Medical Center Alpha`, `STG-HOSP-2` / `Staging General Clinic Beta`) using synthetic codes, slugs, and `@example.invalid` / `555-01xx` contacts.
   - Insert clean, non-duplicate active departments per hospital, `feedback_form` rows, bilingual EN/TA `rating_question` & `yesno_question` sets + form mappings, and synthetic staging-only bcrypt `hospital_admin` & `system_admin` test accounts.
   - Insert synthetic initial/repeat-visit patients (`STG-UHID-*`), `feedback_submission`, `ratings`, `yesno_answer`, `referral`, `suggestion`, `appreciation`, and `complaint_review` records for E2E testing.
4. **Step 4 — Verify & Test Preview End-to-End:**
   - Confirm `18` canonical tables, `0` legacy plural tables, RLS enabled, and execute API & browser verification through `https://hms-2-4-git-staging-avaneesh-ravis-projects.vercel.app`.

**Status:** Inspection complete. Zero SQL executed; zero tables or records created or modified. **Stopped and awaiting your approval.**
