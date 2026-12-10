# HMS V6.6 — Existing Supabase Read-Only Schema Assessment

**Assessment Date:** 2026-12-10  
**Repository:** `Avaneesh-ravi/HMS_2.4`  
**Workspace:** `C:\xampp\htdocs\HMS_V6.6\`  
**Mode:** Strictly read-only (no SQL executed, no records modified, no migrations applied, no deployments)

---

## 1. Live Database Connection Status: **BLOCKED (No Credentials Configured)**

Documented, sanctioned configuration sources in the workspace were checked before attempting any database connection:

| Source Checked | Result |
|---|---|
| `.env` file in workspace root | **Not found** (only `.env.example` exists) |
| `process.env.DATABASE_URL` | **Not set** (`False`) |
| `process.env.DB_HOST` / `DB_*` env vars | **Not set** (`False`) |
| Connected Supabase / PostgreSQL MCP or plugin | **Not installed / Not connected** |

Per security rules, no credentials were invented, no legacy/backup files were mined for secrets, and no mock or assumed schema facts are presented as live Supabase observations.

---

## 2. Assessment Status Across the 6 Required Areas

| Assessment Area | Live Supabase Status | Notes & Repository Baseline |
|---|---|---|
| **1. Existing tables and columns** | **BLOCKED / NOT VERIFIED** | Local schema expectation (`database_schema.sql`) defines `18` active `public.*` tables. Live Supabase columns (including whether legacy `feedbacks`, `patients`, `hospitals` still exist) cannot be read until a connection is provided. |
| **2. Applied and unapplied migrations** | **BLOCKED / NOT VERIFIED** | Three repository migration scripts exist: `database_migration_cleanup.sql`, `database_migration_phase2a_ratings.sql`, and `database_migration_phase2c_visits_and_departments.sql`. Whether any of these were previously run in the Supabase SQL Editor cannot be confirmed without live DB inspection. |
| **3. Existing indexes and constraints** | **BLOCKED / NOT VERIFIED** | Live presence and exact column definitions of `uq_patient_uhid`, `fk_ratings_submission`, `idx_ratings_submission_id`, `fk_referral_submission`, `idx_referral_submission_id`, `idx_department_hospital_active_name_unique`, and PK default sequences cannot be verified offline. |
| **4. Department duplicate conflicts** | **BLOCKED / NOT VERIFIED** | Local dump `database_dump_with_data.sql:124-125` shows pre-existing **inactive** duplicate rows (`Neurology` IDs `14` & `15`, `is_active = FALSE` in hospital `1`), which do not violate `WHERE COALESCE(is_active, true) = true`. Whether live Supabase has duplicate **active** department names must be queried before running `database_migration_phase2c_visits_and_departments.sql`. |
| **5. Missing database objects** | **BLOCKED / NOT VERIFIED** | Cannot determine live gaps (`ratings.submission_id`, `feedback_submission.visit_type`/`op_no`/`op_date`/`ip_no`/`admission_date`/`discharge_date`, `referral.submission_id`, `complaint_review`, PK sequences, RLS status) without live catalog access. |
| **6. Migration compatibility risks** | **STATIC REVIEW ONLY** | Static comparison against `database_schema.sql` & `database_dump_with_data.sql` identifies the pre-flight risks documented in Section 3 below; live confirmation remains blocked. |

---

## 3. Known Static Migration Compatibility Risks (From Local SQL Files)

Until the live database catalog is queried, static review of `database_schema.sql`, `database_dump_with_data.sql`, and the three migration files highlights five key checks required before applying any migration:

1. **`database_migration_cleanup.sql` Warning (Credential Sync + Legacy Table Drop):**
   - Drops `public.feedbacks`, `public.patients`, and `public.hospitals` (`CASCADE`) and **resets** `hospital_admin` (`hospital_id IN (1, 2, 3)`) and `system_admin` `password_hash` values to the baseline bcrypt hashes in that script.
   - **Risk:** If admins changed passwords or added custom data to plural tables in live Supabase, running the full `database_migration_cleanup.sql` verbatim would overwrite admin hashes. Inspect row counts first before touching anything in cleanup!
2. **`database_migration_phase2c_visits_and_departments.sql` Active Duplicate Preflight Abort Risk:**
   - The `DO $$ ... END $$;` preflight inside `BEGIN; ... COMMIT;` checks `(hospital_id, LOWER(TRIM(department_name))) WHERE COALESCE(is_active, true) = true` (`HAVING COUNT(*) > 1`). If live `department` contains any duplicate active names, it raises an `EXCEPTION` and rolls back the entire Phase 2C migration cleanly without mutating any data.
3. **`uq_patient_uhid` Constraint Scope (`api/submit-feedback.js:268`):**
   - `submit-feedback.js` executes `ON CONFLICT ON CONSTRAINT uq_patient_uhid DO UPDATE SET ...`. Verify in live `pg_constraint` whether `uq_patient_uhid` spans `(uhid)` globally or `(hospital_id, uhid)` cleanly.
4. **Primary Key Sequences / `DEFAULT nextval(...)`:**
   - `database_schema.sql` lists `NOT NULL` primary keys (`patient_id`, `submission_id`, `department_id`, `question_id`, `rating_id`, `referral_id`, etc.) without inline `SERIAL`/`IDENTITY` DDL. Verify `column_default` / `pg_sequences` in live Supabase so inserts returning IDs work without `23502` or duplicate PK errors.
5. **RLS & App Connection Role:**
   - Verify `pg_tables.rowsecurity` and ensure the server connection role matches `BYPASSRLS` / `postgres` (per `TOI_DOCUMENT.md`).

---

## 4. Exact Read-Only Diagnostic SQL Queries to Run Once Connected

Run these strictly `SELECT`-only queries once live Supabase credentials are supplied in `.env` (or via an authenticated Supabase MCP connection):

```sql
-- 1) Existing tables, row-level security status, and estimated row counts
SELECT t.table_name, pt.rowsecurity
FROM information_schema.tables t
JOIN pg_tables pt ON pt.schemaname = t.table_schema AND pt.tablename = t.table_name
WHERE t.table_schema = 'public'
ORDER BY t.table_name;

-- 2) Phase 2A / 2C migration column & object check (applied vs unapplied)
SELECT
  EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('feedbacks','patients','hospitals')) AS has_legacy_plural_tables,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ratings' AND column_name='submission_id') AS has_ratings_submission_id,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='feedback_submission' AND column_name='op_no') AS has_sub_visit_cols,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='referral' AND column_name='submission_id') AS has_referral_submission_id,
  EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='complaint_review') AS has_complaint_review,
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_ratings_submission') AS has_fk_ratings_submission,
  EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fk_referral_submission') AS has_fk_referral_submission,
  EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='idx_department_hospital_active_name_unique') AS has_idx_dept_active_unique;

-- 3) Constraints, indexes, and PK column defaults across key tables
SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
ORDER BY table_name, conname;

SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('hospital','department','patient','feedback_submission','ratings','referral','complaint_review','rating_question','yesno_question')
ORDER BY table_name, ordinal_position;

-- 4) Department duplicate conflict check (active vs inactive)
SELECT hospital_id, LOWER(TRIM(department_name)) AS normalized_name,
       COUNT(*) AS active_count,
       ARRAY_AGG(department_id ORDER BY department_id ASC) AS active_ids
FROM public.department
WHERE COALESCE(is_active, true) = true
GROUP BY hospital_id, LOWER(TRIM(department_name))
HAVING COUNT(*) > 1;

SELECT hospital_id, LOWER(TRIM(department_name)) AS normalized_name,
       COUNT(*) AS total_count,
       ARRAY_AGG(department_id || ':' || COALESCE(is_active::text, 'null') ORDER BY department_id ASC) AS id_status_list
FROM public.department
GROUP BY hospital_id, LOWER(TRIM(department_name))
HAVING COUNT(*) > 1;
```

---

## 5. How to Unblock

Provide live PostgreSQL access via either:
1. Adding a gitignored `.env` file in `C:\xampp\htdocs\HMS_V6.6\` (following `.env.example`) containing your read/connection credentials (`DATABASE_URL` or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASS`, and `JWT_SECRET`), **or**
2. Connecting the official **Supabase** plugin in Antigravity (`antigravity-plugins-partners/plugin/supabase`) and signing in to your project.

Once connected, re-run the read-only assessment against your live Supabase project and update this document with actual verified database observations before approving any migration execution.
