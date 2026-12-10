# HMS V6.6 — Phase 3A Least-Privilege Read-Only Database Role Setup

**Target Supabase Project:** `HMS` (`oeithmuipahqhaoznznd`, region `ap-northeast-1`, PostgreSQL `17.6.1.147`)  
**Status:** **FOR REVIEW ONLY — NO SQL EXECUTED.** Zero roles, passwords, policies, tables, or settings were modified.

---

## 1. Live PostgreSQL Role, Grant & RLS Inspection (`oeithmuipahqhaoznznd`)

Read-only inspection of `pg_roles`, `pg_auth_members`, `pg_class`, `pg_policies`, `pg_tables`, `pg_namespace`, and `information_schema.table_privileges` revealed the following critical constraints:

### 1.1 Existing Roles & Privileges
- **`postgres` (SQL Editor / Owner Role):** Table owner of all `18` canonical `public.*` tables (`rolsuper = false`, `rolcreaterole = true`, `rolcreatedb = true`, `rolbypassrls = true`). Because `postgres` is **not** a PostgreSQL `SUPERUSER`, it can create `LOGIN` roles (`NOSUPERUSER`), **cannot** assign `BYPASSRLS` to a custom role (`ERROR: 42501: must be superuser to change bypassrls attribute`).
- **`supabase_read_only_user`:** Built-in Supabase role (`rolcanlogin = true`, `rolbypassrls = true`, member of `pg_read_all_data` and `pg_monitor`). Modifying its password would touch an existing Supabase-managed role and exposes all database schemas (`pg_read_all_data`) rather than only the HMS tables.
- **`pg_read_all_data`:** `postgres` holds `ADMIN OPTION` on `pg_read_all_data`, **but** `pg_read_all_data` grants read access across every schema (`auth`, `storage`, etc.) and still does **not** set `rolbypassrls = true`.
- **`service_role`:** Has `rolbypassrls = true`, **but** holds `INSERT, UPDATE, DELETE, TRUNCATE` on all `18` `public.*` tables (violates read-only safety).
- **`anon` / `authenticated`:** Have table-level SQL grants on `public.*`, blocked at row level because RLS is enabled with `0` policies.

### 1.2 RLS Status Across All 18 Canonical `public.*` Tables
- **All `18` tables** in `public` currently have `rls_enabled = true` (`relforcerowsecurity = false`) and **`0` RLS policies** (`policy_count = 0`).
- **Implication:** Any newly created least-privilege `LOGIN` role (`hms_readonly`) without `BYPASSRLS` will have every `SELECT` return **`0` rows** under PostgreSQL's default-deny RLS unless explicitly permitted by a role-scoped `FOR SELECT` policy (`TO hms_readonly`).

### 1.3 Minimum Schema & Table Scope Required by Phase 3A API Handlers
Static inspection across all files in `api/*.js` confirmed active handlers query **`17` of the `18` canonical tables** (excluding `public.device_binding`, which has `0` references anywhere in `api/`):

- **Catalog & Auth:** `public.hospital`, `public.hospital_admin`, `public.system_admin`
- **Forms, Questions & Departments:** `public.feedback_form`, `public.feedback_form_rating_question`, `public.feedback_form_yesno_question`, `public.rating_question`, `public.yesno_question`, `public.department`
- **Patients & Submissions (Read):** `public.patient`, `public.feedback_submission`, `public.complaint_review`, `public.ratings`, `public.yesno_answer`, `public.suggestion`, `public.appreciation`, `public.referral`
- **Excluded (Unused by API):** `public.device_binding` (`0` API queries — no `SELECT` grant needed)
- **System Catalogs:** `information_schema` (`USAGE` already granted to `=U` / `PUBLIC`) is required by `get-responses.js:62` and `get-patient.js:85` for `information_schema.columns` schema capability probes; `pg_catalog` is already `USAGE`-accessible to `PUBLIC`.

---

## 2. Proposed Least-Privilege SQL Script (**FOR REVIEW ONLY — DO NOT EXECUTE**)

> [!CAUTION]
> **DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL.**
> Notice two explicit sections below:
> - **Part A** creates the isolated `hms_readonly` role with strict `USAGE` + `SELECT`-only privileges on the `17` API-queried tables (zero `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`CREATE`/sequence/DDL permissions, zero modifications to existing roles or data).
> - **Part B** adds **role-isolated `FOR SELECT` RLS policies (`TO hms_readonly` only)**. Because all `18` tables have `RLS = ON` with `0` policies and `postgres` cannot grant `BYPASSRLS`, Part B is required for `hms_readonly` to read rows; it has zero effect on `anon`, `authenticated`, `service_role`, or `postgres` and can be cleanly dropped after testing.
>
> Replace `<REPLACE_WITH_STRONG_PASSWORD>` locally inside the Supabase SQL Editor — **never paste the password into chat or files tracked by Git**.

```sql
-- =============================================================================
-- HMS V6.6 — Proposed Least-Privilege Read-Only Role Setup (FOR REVIEW ONLY)
-- Target: HMS (oeithmuipahqhaoznznd), PostgreSQL 17
-- =============================================================================

BEGIN;

-- PART A: Dedicated least-privilege read-only role + minimum schema/table grants
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'hms_readonly') THEN
        CREATE ROLE hms_readonly WITH
            LOGIN
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOINHERIT
            NOREPLICATION
            CONNECTION LIMIT 10
            PASSWORD '<REPLACE_WITH_STRONG_PASSWORD>';
    END IF;
END $$;

-- Lock down default/schema privileges for this role to minimum USAGE only
REVOKE ALL ON SCHEMA public FROM hms_readonly;
GRANT USAGE ON SCHEMA public TO hms_readonly;

-- Ensure no accidental write/DDL grants exist for hms_readonly
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM hms_readonly;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM hms_readonly;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM hms_readonly;

-- Grant SELECT ONLY on the exact 17 canonical tables queried by api/*.js
-- (public.device_binding is intentionally excluded — unused by API handlers)
GRANT SELECT ON TABLE
    public.hospital,
    public.hospital_admin,
    public.system_admin,
    public.feedback_form,
    public.feedback_form_rating_question,
    public.feedback_form_yesno_question,
    public.rating_question,
    public.yesno_question,
    public.department,
    public.patient,
    public.feedback_submission,
    public.complaint_review,
    public.ratings,
    public.yesno_answer,
    public.suggestion,
    public.appreciation,
    public.referral
TO hms_readonly;

-- Prevent automatic write access on future objects created by postgres
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON TABLES FROM hms_readonly;

-- =============================================================================
-- PART B: Role-isolated SELECT-only RLS policies for hms_readonly
-- Required because all 18 canonical tables have RLS enabled with 0 policies,
-- and Supabase SQL Editor (postgres) is non-superuser so cannot grant BYPASSRLS.
-- Strictly scoped TO hms_readonly; leaves anon/authenticated default-deny intact.
-- =============================================================================
DO $$
DECLARE
    tbl TEXT;
    pol TEXT := 'hms_readonly_phase3_select';
    target_tables TEXT[] := ARRAY[
        'hospital',
        'hospital_admin',
        'system_admin',
        'feedback_form',
        'feedback_form_rating_question',
        'feedback_form_yesno_question',
        'rating_question',
        'yesno_question',
        'department',
        'patient',
        'feedback_submission',
        'complaint_review',
        'ratings',
        'yesno_answer',
        'suggestion',
        'appreciation',
        'referral'
    ];
BEGIN
    FOREACH tbl IN ARRAY target_tables LOOP
        IF NOT EXISTS (
            SELECT 1
            FROM pg_policies
            WHERE schemaname = 'public'
              AND tablename = tbl
              AND policyname = pol
        ) THEN
            EXECUTE format(
                'CREATE POLICY %I ON public.%I FOR SELECT TO hms_readonly USING (true)',
                pol,
                tbl
            );
        END IF;
    END LOOP;
END $$;

COMMIT;
```

### Optional Cleanup Script After Phase 3A Finishes (For Reference Only)

```sql
BEGIN;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOR tbl IN
        SELECT tablename FROM pg_policies
        WHERE schemaname = 'public' AND policyname = 'hms_readonly_phase3_select'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS hms_readonly_phase3_select ON public.%I', tbl);
    END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM hms_readonly;
REVOKE USAGE ON SCHEMA public FROM hms_readonly;
DROP ROLE IF EXISTS hms_readonly;

COMMIT;
```

---

## 3. Local `.env` Configuration Instructions (Node.js `pg` Client)

Once you approve and create `hms_readonly` on `HMS` (`oeithmuipahqhaoznznd`), configure `C:\xampp\htdocs\HMS_V6.6\.env` locally on your machine (**never commit `.env` or paste secrets into chat**):

### Important Supabase Pooler vs Direct Connection Note for Custom Roles
1. **Option 1 — Direct PostgreSQL Connection (`db.oeithmuipahqhaoznznd.supabase.co`):**
   - Custom PostgreSQL roles (`hms_readonly`) authenticate directly with PostgreSQL without requiring Supavisor tenant-pooler user mapping.
   - **Note:** Direct `db.<ref>.supabase.co` uses **IPv6** by default on Supabase unless the IPv4 add-on is enabled on your project.
   - `.env` entries:
     ```dotenv
     DB_HOST=db.oeithmuipahqhaoznznd.supabase.co
     DB_PORT=5432
     DB_NAME=postgres
     DB_USER=hms_readonly
     DB_PASS=<password_you_set_for_hms_readonly>
     JWT_SECRET=<32_plus_char_local_random_secret>
     ```
2. **Option 2 — Supabase IPv4 Session Pooler (If Local Network Is IPv4-Only):**
   - Copy the exact **Session Pooler** host from Supabase Dashboard (`HMS` -> **Connect** -> **Session pooler**, `ap-northeast-1`, port `5432`, e.g. `aws-0-ap-northeast-1.pooler.supabase.com` or `aws-1-...`).
   - With Supavisor, custom role usernames use the tenant-qualified format **`<role>.<project_ref>`**:
     ```dotenv
     DB_HOST=<session-pooler-host-from-supabase-connect>
     DB_PORT=5432
     DB_NAME=postgres
     DB_USER=hms_readonly.oeithmuipahqhaoznznd
     DB_PASS=<password_you_set_for_hms_readonly>
     JWT_SECRET=<32_plus_char_local_random_secret>
     ```
   - *(Note: If Supavisor rejects a newly created custom Postgres role on a Free-tier shared pooler because Supavisor only syncs dashboard-managed roles or `postgres.<ref>`, use Option 1 over IPv6 or test with `supabase_read_only_user.oeithmuipahqhaoznznd` only if explicitly desired.)*
3. **Single Connection String Alternative (`DATABASE_URL`):**
   - [api/_lib/db.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/db.js#L8-L18) also accepts `DATABASE_URL=postgresql://<DB_USER>:<URL_ENCODED_PASS>@<DB_HOST>:5432/postgres` with `ssl: { rejectUnauthorized: false }` built in.

### How Connectivity & Least-Privilege Read-Only Access Will Be Verified Next
Once `.env` is saved locally, Phase 3A.1 Steps 3–4 will run via `node --env-file=.env`:
1. Confirm `SELECT current_user, current_database()` returns `hms_readonly` / `postgres`.
2. Confirm `SELECT` works on `hospital`, `patient`, `feedback_submission`, etc., and confirm `INSERT`/`UPDATE`/`DELETE` attempts would be rejected by Postgres permissions (`permission denied`) without running any test mutations against real data.
3. Re-run `P3-RO-01` through `P3-RO-08` through the real `api/*.js` handlers without any mock DB module.
