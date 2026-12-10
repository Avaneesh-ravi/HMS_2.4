# HMS V6.6 — Legacy Table Removal Assessment & Plan

**Target Unwanted Legacy Tables:**
1. `public.hospitals`
2. `public.patients`
3. `public.feedbacks`

**Intended Canonical Tables:**
- `public.hospital`
- `public.patient`
- `public.feedback_submission`

**Supabase Project Inspected (Read-Only):** `HMS` (Project Ref: `oeithmuipahqhaoznznd`, PostgreSQL `17.6.1.147`)  
**Assessment Mode:** Strictly read-only inspection and planning. Zero tables were dropped, renamed, altered, or truncated; zero records were modified; zero migrations were executed; zero application files were edited.

---

## Executive Summary & Final Classification

| Legacy Table | Active Repo Code Dependencies (`api/`, `frontend_source/`) | Live Row Count | External Incoming FKs / Views / Triggers / Functions / Policies | Internal Legacy Dependencies | Final Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `public.feedbacks` | None (`0` SQL references) | `1` row (`2026-07-04` v1 prototype row) | `0` external incoming FKs, `0` views, `0` triggers, `0` functions, `0` RLS policies | Holds outgoing FKs `feedbacks_ibfk_1 -> patients(id)` and `feedbacks_ibfk_2 -> hospitals(id)` | **`SAFE TO REMOVE`** *(Drop 1st; confirm 1 legacy row is unwanted/backed up)* |
| `public.patients` | None (`0` SQL references) | `2` rows (`2026-07-04`: `id=1` also exists in `patient`; `id=2` exists only in `patients`) | `0` external incoming FKs, `0` views, `0` triggers, `0` functions, `0` RLS policies | Referenced by `feedbacks.feedbacks_ibfk_1`; holds outgoing FK `patients_ibfk_1 -> hospitals(id)` | **`SAFE TO REMOVE`** *(Drop 2nd after `feedbacks`; confirm `id=2` prototype row is unwanted/backed up)* |
| `public.hospitals` | None (`0` SQL references) | `3` rows (`2026-07-04` placeholder hospitals superseded by `hospital`) | `0` external incoming FKs, `0` views, `0` triggers, `0` functions, `0` RLS policies | Referenced by `feedbacks.feedbacks_ibfk_2` and `patients.patients_ibfk_1` | **`SAFE TO REMOVE`** *(Drop 3rd after `feedbacks` & `patients`; confirm 3 prototype rows are unwanted/backed up)* |

> [!NOTE]
> All three tables come from an early July 2026 v1 / MySQL-migrated prototype schema (identifiable by `*_ibfk_*` foreign-key names, columns like `q1_cleanliness` / `q2_staff_behavior` / `q3_doctor_care`, and timestamps on `2026-07-04`). None of the `18` canonical HMS V6.6 tables or active application queries reference them. Because `feedbacks`, `patients`, and `hospitals` currently contain `1`, `2`, and `3` rows respectively, confirm you do not need those July 4 prototype rows preserved beyond your existing `.sql` backup before executing the guarded `RESTRICT` drop script in Phase 4.

---

## Phase 1: Repository Dependency Inspection

Searched all frontend source files (`frontend_source/src/`), Vercel serverless handlers and shared helpers (`api/*.js`, `api/_lib/*.js`), root SQL files (`database_*.sql`), tests (`tests/hms.test.mjs`), configuration (`vercel.json`, `package.json`, `.env.example`), project documentation, and local archived/legacy folders.

### 1.1 Active Application Code (`api/` and `frontend_source/`)

Regex search for whole words `\b(hospitals|patients|feedbacks)\b` returned **zero** SQL queries, table definitions, ORM models, or schema dependencies referencing `public.hospitals`, `public.patients`, or `public.feedbacks`:

- **Backend (`api/*.js` and `api/_lib/*.js`):**
  - Only [api/get-hospitals.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-hospitals.js#L24-L50) matches the token `hospitals`, strictly as a JavaScript array variable (`const hospitals = ...`), JSON response property (`hospitals: hospitals`), and log/error message strings (`Error in get-hospitals API:`). Its SQL query at line 19 targets `FROM hospital`.
  - Zero occurrences of `patients` or `feedbacks` anywhere in `api/`.
- **Frontend (`frontend_source/src/`):**
  - [api.service.ts](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/services/api.service.ts#L111-L127), [App.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/App.tsx#L501), and [HospitalSelection.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/HospitalSelection.tsx#L19-L302) use `hospitals` only as a TypeScript array variable/state (`setHospitals`, `data.hospitals`) or API endpoint path (`/api/get-hospitals`).
  - [AdminDashboard.tsx](file:///c:/xampp/htdocs/HMS_V6.6/frontend_source/src/app/components/AdminDashboard.tsx#L2342) uses `patients` once in English UI prose. Zero SQL/table references to `patients` or `feedbacks`.
- **Routing, Config & Tests:**
  - [vercel.json](file:///c:/xampp/htdocs/HMS_V6.6/vercel.json#L5-L14) maps `/api/get-hospitals` rewrites.
  - [tests/hms.test.mjs](file:///c:/xampp/htdocs/HMS_V6.6/tests/hms.test.mjs#L104) uses `hospitals` only as response fixture/URL properties.

### 1.2 SQL Schema, Migrations, and Views/Triggers/Functions

Inspected all root SQL files (`database_schema.sql`, `database_dump_with_data.sql`, `database_migration_phase2a_ratings.sql`, `database_migration_phase2c_visits_and_departments.sql`, `database_migration_cleanup.sql`):

- **[database_schema.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_schema.sql)** and **[database_dump_with_data.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_dump_with_data.sql):**
  - Define the same 18 canonical `public.*` tables (`appreciation`, `complaint_review`, `department`, `device_binding`, `feedback_form`, `feedback_form_rating_question`, `feedback_form_yesno_question`, `feedback_submission`, `hospital`, `hospital_admin`, `patient`, `rating_question`, `ratings`, `referral`, `suggestion`, `system_admin`, `yesno_answer`, `yesno_question`).
  - Neither `public.hospitals`, `public.patients`, nor `public.feedbacks` exists in `database_schema.sql` or `database_dump_with_data.sql`.
  - **Views, Triggers, Functions, Procedures, RLS Policies:** `0` `CREATE VIEW`, `CREATE TRIGGER`, `CREATE FUNCTION`, `CREATE PROCEDURE`, or `CREATE POLICY` statements exist in root `database_*.sql` files. No `REFERENCES` clause in any root `.sql` file points to `hospitals`, `patients`, or `feedbacks`.
- **[database_migration_cleanup.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_cleanup.sql#L12-L15):**
  - Contains legacy `DROP TABLE IF EXISTS public.feedbacks CASCADE;`, `DROP TABLE IF EXISTS public.patients CASCADE;`, `DROP TABLE IF EXISTS public.hospitals CASCADE;`.
  - **Warning:** Do **not** execute `database_migration_cleanup.sql` for this cleanup task because it uses `CASCADE` **and** lines 18–51 overwrite `password_hash` values in `public.hospital_admin` (`hospital_id IN (1, 2, 3)`) and `public.system_admin`.
- **Other migration SQL files:**
  - `database_migration_phase2a_ratings.sql`: zero references to plural legacy tables.
  - `database_migration_phase2c_visits_and_departments.sql` (line 97): `patients` appears only in a SQL comment.

### 1.3 Documentation and Local Archived Legacy Folder (`HMS_V2.2/`)

- **[TOI_DOCUMENT.md](file:///c:/xampp/htdocs/HMS_V6.6/TOI_DOCUMENT.md)**, **[AI_DEVELOPMENT_CONTEXT.md](file:///c:/xampp/htdocs/HMS_V6.6/AI_DEVELOPMENT_CONTEXT.md#L59)**, and **[docs/EXISTING_SUPABASE_READ_ONLY_ASSESSMENT.md](file:///c:/xampp/htdocs/HMS_V6.6/docs/EXISTING_SUPABASE_READ_ONLY_ASSESSMENT.md#L29)** document `hospitals`, `patients`, and `feedbacks` as obsolete duplicate/plural tables superseded by `hospital`, `patient`, and `feedback_submission`.
- **Archived legacy PHP workspace (`HMS_V2.2/`):** Contains historical PHP scripts and an older schema (`HMS_V2.2/api/backend/database/schema.sql`) that defined `hospitals` and `patients`. That legacy PHP tree is separate from the active Vercel Node.js (`api/`) + React (`frontend_source/`) HMS V6.6 deployment.

---

## Phase 2: Supabase Live Dependency Inspection (Complete — Verified Read-Only)

Inspected live Supabase project **`HMS`** (`oeithmuipahqhaoznznd`, PostgreSQL `17.6.1.147`) via read-only `supabase_mcp` metadata and `SELECT` queries. All `21` tables in `public` consist of the `18` canonical tables plus the `3` unwanted legacy tables.

### 2.1 Existence, RLS State, and Exact Row Counts

| Table | Exists (`public`) | RLS Enabled | RLS Policies | Live Row Count | Canonical Comparison |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `public.hospitals` | Yes (`BASE TABLE`) | `true` (`relforcerowsecurity: false`) | `0` | **`3`** | `public.hospital` has `3` active rows (`Apollo Healthcare Center`, `City Medical Centre`, `Government Hospital`) |
| `public.patients` | Yes (`BASE TABLE`) | `true` (`relforcerowsecurity: false`) | `0` | **`2`** | `public.patient` has `136` rows |
| `public.feedbacks` | Yes (`BASE TABLE`) | `true` (`relforcerowsecurity: false`) | `0` | **`1`** | `public.feedback_submission` has `173` rows (`2026-07-02 12:41:35` to `2026-11-21 05:06:34.945477`) |

### 2.2 Columns, Indexes, and Constraints

1. **`public.hospitals`**
   - **Columns:** `id` (`integer NOT NULL`), `name` (`varchar NOT NULL`), `location` (`varchar NOT NULL`), `created_at` (`timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP`)
   - **Constraints & Indexes:** `hospitals_pkey` (`PRIMARY KEY (id)`), `pg_toast_*`, and sequence `public.hospitals_id_seq`
   - **Outgoing FKs:** None (`0`)
   - **Incoming FKs:** Only from `public.patients` (`patients_ibfk_1`) and `public.feedbacks` (`feedbacks_ibfk_2`) — **zero canonical/external FKs**
2. **`public.patients`**
   - **Columns:** `id` (`integer NOT NULL`), `hospital_id` (`integer NOT NULL`), `full_name` (`varchar NOT NULL`), `mobile_number` (`varchar NOT NULL`), `email` (`varchar NULL DEFAULT NULL`), `created_at` (`timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP`)
   - **Constraints & Indexes:** `patients_pkey` (`PRIMARY KEY (id)`), `uq_patients_mobile_number` (`UNIQUE (mobile_number)`), `idx_patients_hospital_id`, `pg_toast_*`, and sequence `public.patients_id_seq`
   - **Outgoing FKs:** `patients_ibfk_1` (`FOREIGN KEY (hospital_id) REFERENCES hospitals(id) ON DELETE CASCADE`)
   - **Incoming FKs:** Only from `public.feedbacks` (`feedbacks_ibfk_1`) — **zero canonical/external FKs**
3. **`public.feedbacks`**
   - **Columns:** `id` (`integer NOT NULL`), `patient_id` (`integer NOT NULL`), `hospital_id` (`integer NOT NULL`), `q1_cleanliness` (`varchar NOT NULL`), `q2_staff_behavior` (`varchar NOT NULL`), `q3_doctor_care` (`varchar NOT NULL`), `rating` (`integer NOT NULL`), `comments` (`text NULL`), `created_at` (`timestamp without time zone NOT NULL DEFAULT CURRENT_TIMESTAMP`)
   - **Constraints & Indexes:** `feedbacks_pkey` (`PRIMARY KEY (id)`), `idx_feedbacks_hospital_id`, `idx_feedbacks_patient_id`, `pg_toast_*`, and sequence `public.feedbacks_id_seq`
   - **Outgoing FKs:** `feedbacks_ibfk_1` (`FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE`), `feedbacks_ibfk_2` (`FOREIGN KEY (hospital_id) REFERENCES hospitals(id) ON DELETE CASCADE`)
   - **Incoming FKs:** None (`0`)

### 2.3 Views, Triggers, Functions, Policies, and `pg_depend` Check

- **Views & Materialized Views referencing `hospitals`, `patients`, or `feedbacks`:** `0`
- **Triggers on or referencing `hospitals`, `patients`, or `feedbacks`:** `0`
- **User-Defined Functions / Procedures referencing `hospitals`, `patients`, or `feedbacks`:** `0`
- **RLS Policies on or referencing `hospitals`, `patients`, or `feedbacks`:** `0`
- **PostgreSQL `pg_depend` Audit:** Confirmed every dependent database object is internal to the three legacy tables themselves (`pg_toast.*` tables, own btree indexes, and owned sequences `public.feedbacks_id_seq`, `public.hospitals_id_seq`, `public.patients_id_seq`).

### 2.4 Legacy Row & Mock Data Inspection

- **`public.hospitals` (`3` rows, `created_at = 2026-07-04 11:48:28`):**
  - `id=1`: `City General Hospital` (`Downtown`)
  - `id=2`: `Sunrise Medical Center` (`Westside`)
  - `id=3`: `Hope Clinic` (`Eastside`)
  - These are generic v1 placeholder hospital records completely distinct from canonical `public.hospital` (`1 = Apollo Healthcare Center`, `2 = City Medical Centre`, `3 = Government Hospital`).
- **`public.patients` (`2` rows, `hospital_id = 1`, `2026-07-04`):**
  - `id=1` (`2026-07-04 11:50:00`): Matches a record already present in canonical `public.patient`.
  - `id=2` (`2026-07-04 11:53:18`): Exists **only** in `public.patients` (not matched in canonical `public.patient`).
  - *(Personal identifiers intentionally omitted from this repository report.)*
- **`public.feedbacks` (`1` row, `2026-07-04 11:50:23`):**
  - `id=1` (`patient_id=1`, `hospital_id=1`, `q1_cleanliness='Good'`, `q2_staff_behavior='Polite'`, `q3_doctor_care='Satisfied'`, `rating=4`, empty comments) — a single v1 prototype test submission under legacy `City General Hospital` (`id=1`).

---

## Phase 3: Canonical Table Usage Verification

Verified across all active HMS V6.6 serverless API routes (`api/*.js`) and helpers (`api/_lib/*.js`):

| Canonical Table | Verified API Queries |
| :--- | :--- |
| `public.hospital` | [api/get-hospitals.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-hospitals.js#L19), [api/_lib/request.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/request.js#L50-L67), [api/login-ajax.js](file:///c:/xampp/htdocs/HMS_V6.6/api/login-ajax.js#L168), [api/get-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-questions.js#L31), [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js#L40), [api/save-branding.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-branding.js#L50-L55) |
| `public.patient` | [api/get-patient.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-patient.js#L65), [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js#L94), [api/save-office-use.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-office-use.js#L51), [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L266) |
| `public.feedback_submission` | [api/get-patient.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-patient.js#L94), [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js#L93), [api/save-office-use.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-office-use.js#L50-L113), [api/submit-feedback.js](file:///c:/xampp/htdocs/HMS_V6.6/api/submit-feedback.js#L295-L299) |

**Result:** Required HMS V6.6 code changes = **None**. All active backend routes and frontend calls already target canonical `public.hospital`, `public.patient`, and `public.feedback_submission`. Only cleanup migration [database_migration_cleanup.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_cleanup.sql#L12-L15) mentions the three plural legacy tables.

---

## Phase 4: Safe Removal Plan & Proposed SQL Script (Review Only)

### 4.1 Data Preservation Risks & Dependencies to Resolve First

1. **Foreign-Key Dependency Order (Internal Only):**
   - `public.feedbacks` references both `public.patients` and `public.hospitals`.
   - `public.patients` references `public.hospitals`.
   - **Resolution:** Drop in child-to-parent order (`feedbacks` -> `patients` -> `hospitals`) using `RESTRICT`.
2. **Legacy Row Data (`1` + `2` + `3` rows):**
   - All `6` total rows across the three legacy tables are from `2026-07-04` (an obsolete July 4 v1 prototype schema/run).
   - `public.patients` row `id = 2` is not mirrored in canonical `public.patient`, and `public.feedbacks` row `id = 1` uses legacy v1 columns not used by `public.feedback_submission`.
   - **Resolution:** Rely on your existing `.sql` backup (and verify you do not want those July 4 prototype rows preserved in any separate archive table) before giving final approval to drop.
3. **Do Not Use `database_migration_cleanup.sql`:**
   - Avoid [database_migration_cleanup.sql](file:///c:/xampp/htdocs/HMS_V6.6/database_migration_cleanup.sql) because it combines `DROP TABLE ... CASCADE` with `UPDATE` statements resetting admin password hashes.

### 4.2 Proposed SQL Removal Script (For Review Only — DO NOT EXECUTE WITHOUT APPROVAL)

> [!CAUTION]
> **FOR REVIEW ONLY.** Executed zero DDL statements during this assessment. Once you confirm the July 4 prototype rows (`feedbacks`: `1`, `patients`: `2`, `hospitals`: `3`) can be discarded (since your `.sql` backup already covers them), the transactional `RESTRICT` script below safely drops them in child-to-parent order while verifying zero external FKs and zero unexpected new rows were added.

```sql
-- HMS V6.6 Proposed Safe Legacy Table Removal Script
-- FOR REVIEW ONLY — DO NOT EXECUTE WITHOUT EXPLICIT APPROVAL
-- Target project: HMS (oeithmuipahqhaoznznd)

BEGIN;

DO $$
DECLARE
    ext_fk_cnt INTEGER;
    cnt_feedbacks BIGINT := 0;
    cnt_patients  BIGINT := 0;
    cnt_hospitals BIGINT := 0;
BEGIN
    -- Guard 1: Verify zero non-legacy tables hold incoming foreign keys
    SELECT COUNT(*) INTO ext_fk_cnt
    FROM pg_constraint c
    WHERE c.confrelid::oid IN (
        COALESCE(to_regclass('public.feedbacks')::oid, 0::oid),
        COALESCE(to_regclass('public.patients')::oid, 0::oid),
        COALESCE(to_regclass('public.hospitals')::oid, 0::oid)
    )
      AND c.conrelid::oid NOT IN (
        COALESCE(to_regclass('public.feedbacks')::oid, 0::oid),
        COALESCE(to_regclass('public.patients')::oid, 0::oid),
        COALESCE(to_regclass('public.hospitals')::oid, 0::oid)
    );

    IF ext_fk_cnt > 0 THEN
        RAISE EXCEPTION 'Abort: % external foreign key(s) reference legacy tables', ext_fk_cnt;
    END IF;

    -- Guard 2: Verify exact observed prototype row counts have not grown
    IF to_regclass('public.feedbacks') IS NOT NULL THEN
        SELECT COUNT(*) INTO cnt_feedbacks FROM public.feedbacks;
        IF cnt_feedbacks > 1 THEN
            RAISE EXCEPTION 'Abort: public.feedbacks row count (%) exceeds audited baseline (1)', cnt_feedbacks;
        END IF;
    END IF;

    IF to_regclass('public.patients') IS NOT NULL THEN
        SELECT COUNT(*) INTO cnt_patients FROM public.patients;
        IF cnt_patients > 2 THEN
            RAISE EXCEPTION 'Abort: public.patients row count (%) exceeds audited baseline (2)', cnt_patients;
        END IF;
    END IF;

    IF to_regclass('public.hospitals') IS NOT NULL THEN
        SELECT COUNT(*) INTO cnt_hospitals FROM public.hospitals;
        IF cnt_hospitals > 3 THEN
            RAISE EXCEPTION 'Abort: public.hospitals row count (%) exceeds audited baseline (3)', cnt_hospitals;
        END IF;
    END IF;
END $$;

-- Drop in child -> parent order using RESTRICT (never CASCADE)
DROP TABLE IF EXISTS public.feedbacks RESTRICT;
DROP TABLE IF EXISTS public.patients RESTRICT;
DROP TABLE IF EXISTS public.hospitals RESTRICT;

COMMIT;
```

---

## Final Per-Table Determination

- `public.feedbacks`: **`SAFE TO REMOVE`** *(Drop 1st; `0` code dependencies, `0` external FKs/views/triggers/functions/policies, `1` obsolete July 4 prototype row)*
- `public.patients`: **`SAFE TO REMOVE`** *(Drop 2nd after `feedbacks`; `0` code dependencies, `0` external FKs/views/triggers/functions/policies, `2` July 4 prototype rows)*
- `public.hospitals`: **`SAFE TO REMOVE`** *(Drop 3rd after `feedbacks` and `patients`; `0` code dependencies, `0` external FKs/views/triggers/functions/policies, `3` placeholder hospital rows superseded by `public.hospital`)*

---

## Phase 5: Approved Removal Execution Log (`BLOCKED — NOT EXECUTED`)

- **Attempted Execution Date & Time:** `2026-12-10T12:09+05:30`
- **Supabase Project Reference:** `oeithmuipahqhaoznznd` (`HMS`, database `postgres`)
- **Pre-Execution Check Results:** **PASS**
  - Legacy tables verified present: `public.feedbacks` (`1` row), `public.patients` (`2` rows), `public.hospitals` (`3` rows).
  - External foreign keys referencing legacy tables: `0`.
  - All `18` canonical `public.*` tables verified present and independent.
- **Execution Outcome:** **`BLOCKED / NOT EXECUTED`**
  - Both `supabase_mcp:execute_sql` and `supabase_mcp:apply_migration` returned client confirmation cancellation before reaching PostgreSQL:
    `{"status":"cancelled","message":"The client cancelled this confirmation 0.1 s after it was sent. Nothing was run. If you didn't see a confirmation prompt, your client may have cancelled it automatically."}`
  - **Tables Removed:** None (`0` — `public.feedbacks`, `public.patients`, and `public.hospitals` remain intact)
  - **Records Removed:** `0`
- **Before-and-After Canonical & Legacy Row Counts (Verified Unchanged):**

| Table (`public.*`) | Before Count | After Attempt Count | Status |
| :--- | :--- | :--- | :--- |
| `appreciation` | `34` | `34` | Preserved (unchanged) |
| `complaint_review` | `36` | `36` | Preserved (unchanged) |
| `department` | `38` | `38` | Preserved (unchanged) |
| `device_binding` | `2` | `2` | Preserved (unchanged) |
| `feedback_form` | `6` | `6` | Preserved (unchanged) |
| `feedback_form_rating_question` | `35` | `35` | Preserved (unchanged) |
| `feedback_form_yesno_question` | `20` | `20` | Preserved (unchanged) |
| `feedback_submission` | `173` | `173` | Preserved (unchanged) |
| `hospital` | `3` | `3` | Preserved (unchanged) |
| `hospital_admin` | `3` | `3` | Preserved (unchanged) |
| `patient` | `136` | `136` | Preserved (unchanged) |
| `rating_question` | `85` | `85` | Preserved (unchanged) |
| `ratings` | `1016` | `1016` | Preserved (unchanged) |
| `referral` | `34` | `34` | Preserved (unchanged) |
| `suggestion` | `47` | `47` | Preserved (unchanged) |
| `system_admin` | `1` | `1` | Preserved (unchanged) |
| `yesno_answer` | `493` | `493` | Preserved (unchanged) |
| `yesno_question` | `57` | `57` | Preserved (unchanged) |
| `feedbacks` *(legacy)* | `1` | `1` | **Not removed (blocked by MCP confirmation cancel)** |
| `patients` *(legacy)* | `2` | `2` | **Not removed (blocked by MCP confirmation cancel)** |
| `hospitals` *(legacy)* | `3` | `3` | **Not removed (blocked by MCP confirmation cancel)** |

- **Post-Check Verification:** Confirmed all `18` canonical tables and their exact record counts (including `hospital`, `patient`, `feedback_submission`, `hospital_admin`, and `system_admin`) remain `100%` intact, and zero partial changes occurred.
- **How to Complete Removal:** Because the MCP host auto-cancelled destructive DDL confirmation (`0.1s` timeout), either approve destructive tool prompts in the IDE settings / confirmation dialog if supported, or paste and run the guarded `BEGIN ... DROP TABLE ... RESTRICT ... COMMIT;` script from Section 4.2 directly in the **Supabase SQL Editor** for project `oeithmuipahqhaoznznd`, then let me re-run read-only post-deletion verification.
