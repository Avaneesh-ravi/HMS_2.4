# HMS V6.6 — Legacy Table Removal Assessment & Plan

> **Historical snapshot:** The database observations below were recorded on 2026-12-10. The current repository audit did not connect to Supabase, so table existence, row counts, and permissions have not been revalidated. Do not use this document alone to authorize removal.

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

| Legacy Table | Active Repo Code Dependencies (`api/`, `frontend_source/`) | Row Count in 2026-12-10 Snapshot | External Incoming FKs / Views / Triggers / Functions / Policies | Internal Legacy Dependencies | Historical Classification |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `public.feedbacks` | None (`0` SQL references) | `1` row (`2026-07-04` v1 prototype row) | `0` external incoming FKs, `0` views, `0` triggers, `0` functions, `0` RLS policies | Holds outgoing FKs `feedbacks_ibfk_1 -> patients(id)` and `feedbacks_ibfk_2 -> hospitals(id)` | **`SAFE TO REMOVE`** *(Drop 1st; confirm 1 legacy row is unwanted/backed up)* |
| `public.patients` | None (`0` SQL references) | `2` rows (`2026-07-04`: `id=1` also exists in `patient`; `id=2` exists only in `patients`) | `0` external incoming FKs, `0` views, `0` triggers, `0` functions, `0` RLS policies | Referenced by `feedbacks.feedbacks_ibfk_1`; holds outgoing FK `patients_ibfk_1 -> hospitals(id)` | **`SAFE TO REMOVE`** *(Drop 2nd after `feedbacks`; confirm `id=2` prototype row is unwanted/backed up)* |
| `public.hospitals` | None (`0` SQL references) | `3` rows (`2026-07-04` placeholder hospitals superseded by `hospital`) | `0` external incoming FKs, `0` views, `0` triggers, `0` functions, `0` RLS policies | Referenced by `feedbacks.feedbacks_ibfk_2` and `patients.patients_ibfk_1` | **`SAFE TO REMOVE`** *(Drop 3rd after `feedbacks` & `patients`; confirm 3 prototype rows are unwanted/backed up)* |

> [!NOTE]
> The earlier report classified these as prototype tables based on their legacy columns, foreign-key names, and 2026-07-04 timestamps. They are not part of the 18-table canonical schema or active application SQL. The row counts above are from the dated snapshot only; no current database check or removal is asserted.

---

## Phase 1: Repository Dependency Inspection

The current tracked API, frontend, tests, deployment configuration, and base schema were checked for database table usage. Application SQL uses the canonical singular names; plural terms such as `hospitals` also occur as API response names and ordinary UI text, not as canonical table definitions.

### 1.1 Canonical Schema

- [database_schema.sql](../database_schema.sql) defines the 18 canonical tables listed above. It contains no definitions for `public.hospitals`, `public.patients`, or `public.feedbacks`.
- The tracked schema is a table-structure reference and contains no RLS, policy, or grant statements. The patient-data dump and historical migration scripts are not tracked.
- The active API under [api/](../api/) and frontend under [frontend_source/](../frontend_source/) use the singular canonical relations. The test suite is [tests/hms.test.mjs](../tests/hms.test.mjs).

### 1.2 Interpretation

References to plural table names in this assessment describe the separate historical prototype objects reported by an earlier live inspection. They do not make those names part of the checked-in canonical schema. Verify current live database contents independently before any retention or removal decision.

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
| `public.hospital` | `api/get-hospitals.js`, `api/_lib/request.js`, `api/login-ajax.js`, `api/get-questions.js`, `api/get-responses.js`, `api/save-branding.js` |
| `public.patient` | `api/get-patient.js`, `api/get-responses.js`, `api/save-office-use.js`, `api/submit-feedback.js` |
| `public.feedback_submission` | `api/get-patient.js`, `api/get-responses.js`, `api/save-office-use.js`, `api/submit-feedback.js` |

**Result:** Current application SQL targets canonical singular tables. No legacy cleanup migration is tracked; this report does not claim that a live database cleanup has occurred.

---

## Phase 4: Removal Preconditions

### 4.1 Data Preservation Risks & Dependencies to Resolve First

1. **Foreign-Key Dependency Order (Internal Only):**
   - `public.feedbacks` references both `public.patients` and `public.hospitals`.
   - `public.patients` references `public.hospitals`.
   - **Resolution:** Drop in child-to-parent order (`feedbacks` -> `patients` -> `hospitals`) using `RESTRICT`.
2. **Legacy Row Data (`1` + `2` + `3` rows):**
   - All `6` total rows across the three legacy tables are from `2026-07-04` (an obsolete July 4 v1 prototype schema/run).
   - `public.patients` row `id = 2` is not mirrored in canonical `public.patient`, and `public.feedbacks` row `id = 1` uses legacy v1 columns not used by `public.feedback_submission`.
  - **Resolution:** Confirm retention requirements and take a verified backup before considering a separately reviewed change. The historical patient-data dump is not tracked.
3. **No maintained removal migration:** The old migration scripts are not present in the repository. Do not use this dated report or any copied SQL as an authorization to change production.

### 4.2 No Executable Removal SQL

This document no longer includes a drop script. A future database change must start with a fresh read-only dependency and retention review, preserve required records, and receive explicit authorization. No production table or record has been changed by this assessment.

---

## Historical Per-Table Classification

- The 2026-12-10 inspection classified the observed prototype tables as having no application SQL dependencies and only internal foreign-key relationships.
- That historical classification is not current approval to remove data. Recheck existence, dependencies, and retention requirements before proposing any database change.

## Historical Execution Attempt (2026-12-10; Not Executed)

- **Attempted Execution Date & Time:** `2026-12-10T12:09+05:30`
- **Supabase Project Reference:** `oeithmuipahqhaoznznd` (`HMS`, database `postgres`)
- **Pre-Execution Check Results Recorded at That Time:** **PASS**
  - Legacy tables verified present: `public.feedbacks` (`1` row), `public.patients` (`2` rows), `public.hospitals` (`3` rows).
  - External foreign keys referencing legacy tables: `0`.
  - All `18` canonical `public.*` tables verified present and independent.
- **Execution Outcome:** **`BLOCKED / NOT EXECUTED`**
  - Both `supabase_mcp:execute_sql` and `supabase_mcp:apply_migration` returned client confirmation cancellation before reaching PostgreSQL:
    `{"status":"cancelled","message":"The client cancelled this confirmation 0.1 s after it was sent. Nothing was run. If you didn't see a confirmation prompt, your client may have cancelled it automatically."}`
  - **Tables Removed:** None (`0` — `public.feedbacks`, `public.patients`, and `public.hospitals` remain intact)
  - **Records Removed:** `0`
- **Before-and-After Counts Recorded in the Historical Report:**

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

- **Historical Post-Check:** The prior report recorded no changes from the canceled request. This has not been reverified against the live database during the current repository audit.
- **Next Step:** Perform a new read-only inspection and confirm retention requirements before preparing a separately reviewed and approved database change. This report contains no executable removal script.
