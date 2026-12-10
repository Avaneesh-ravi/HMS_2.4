# HMS V6.6 — Phase 3A Read-Only API Test Report

**Date:** `2026-12-10`  
**Target Supabase Project:** `HMS` (`oeithmuipahqhaoznznd`, Environment: **PRODUCTION**, PostgreSQL `17.6.1.147`)  
**Repository:** `Avaneesh-ravi/HMS_2.4` (`C:\xampp\htdocs\HMS_V6.6\`)  
**Scope:** Strictly read-only execution of authorized tests **`P3-RO-01` through `P3-RO-08`**. Zero `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, or DDL executed; zero existing records or passwords modified; zero deployments or git commits/pushes performed.

---

## 1. Executive Summary & Environment Disclosure

- **Database Modification Status:** **`0` mutations** (zero rows inserted, updated, deleted, truncated, or altered).
- **Local `pg` Driver Connection Status (`api/_lib/db.js`):** `.env` is absent in `C:\xampp\htdocs\HMS_V6.6\` (`DATABASE_URL=False`, `DB_HOST=False`, `DB_PASS=False`, `JWT_SECRET=False`).
- **Two-Part Execution Boundary (Transparent Reporting):**
  1. **Direct `api/*.js` Node Handler Execution (No-DB Guard & Session Paths):** Ran directly in-process against the actual handler modules for paths that do not query PostgreSQL (missing parameters, unauthenticated `401` before DB, unsupported `405` methods, untrusted `403` CORS `OPTIONS`, and `GET /api/login-ajax?action=session` with an ephemeral in-memory test JWT).
  2. **Live PostgreSQL Read-Only Query Verification (`supabase_mcp` -> `oeithmuipahqhaoznznd`):** Ran exact `SELECT` queries matching each endpoint's live SQL against production project `oeithmuipahqhaoznznd`.
  3. **DB-Backed End-to-End Handler Calls (`api/*.js` -> `pg` -> `oeithmuipahqhaoznznd`):** Marked **`BLOCKED`** wherever a live `DATABASE_URL` / `DB_PASS` (or `SUPER_ADMIN` plaintext password) is required for `api/_lib/db.js` to open a `pg` pool directly. Live `hospital_admin` login was intentionally **`NOT EXECUTED`** per rule to avoid auto-upgrading `sha256_legacy` hashes via `UPDATE`.

### Overall Status Totals (Across `P3-RO-01`–`P3-RO-08`)

| Layer / Outcome | Count | Notes |
| :--- | :--- | :--- |
| **Handler Guard/Session Checks Executed (`PASS`)** | `18` assertions across `9` handlers | `400`, `401`, `403` CORS, `405`, and `?action=session` verified directly on `api/*.js` |
| **Live PostgreSQL Read-Only Queries Executed (`PASS`)** | `7` SQL query batches via `supabase_mcp` | Verified live `hospital`, `feedback_form`, questions, `department`, `patient`, `feedback_submission` |
| **Full Handler-to-DB Roundtrips (`BLOCKED`)** | `6` DB-backed scenarios | Blocked locally by absent `.env` / `DATABASE_URL` (and missing `SUPER_ADMIN` plaintext password for `P3-RO-04`) |
| **Legacy `hospital_admin` Login (`NOT EXECUTED`)** | `1` skipped | Skipped by policy to avoid `UPDATE hospital_admin` SHA-256 -> bcrypt upgrade |
| **Failures (`FAIL`)** | `0` | No runtime failures or DB errors observed |

---

## 2. Detailed Test Results (`P3-RO-01` through `P3-RO-08`)

| Test ID | Endpoint | Test Scenario | Execution Status | HTTP Status | DB Modification Status | Result & Concrete Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **P3-RO-01** | `GET /api/get-hospitals` | Untrusted CORS preflight (`OPTIONS` with untrusted `Origin`) + live active hospitals list query | **PARTIAL PASS** *(Handler guard + Live SQL `PASS`; HTTP `200` via `pg` `BLOCKED` by missing `.env`)* | Handler: `403` (`OPTIONS` untrusted)<br>Handler `GET`: `BLOCKED` (needs `DATABASE_URL`) | None | Handler rejected untrusted `Origin: https://evil.example` with `403`. Live SQL on `oeithmuipahqhaoznznd` returned `3` active hospitals (`id=1` `ABC1` / `abc-hospital`, `id=2` `CIT2` / `city-medical-centre`, `id=3` `GOV3` / `government-hospital`, all `status = 'Active'`). |
| **P3-RO-02** | `GET /api/get-questions` | Missing `hospital_id` guard (`400`) + live resolution by ID/`slug`/`hospital_code`/invalid + forms, questions, triggers & departments | **PARTIAL PASS** *(Handler `400` + Live SQL `PASS`; HTTP `200` via `pg` `BLOCKED` by missing `.env`)* | Handler: `400` (empty `hospital_id`)<br>Handler `GET ?hospital_id=`: `BLOCKED` (needs `DATABASE_URL`) | None | Handler with `{}` returned `400` (`"Valid hospital identifier is required."`). Live SQL confirmed resolver parity (`id=1 -> 1`, `'abc-hospital' -> 1`, `'CIT2' -> 2`, `99999 -> null`) and active primary forms (`1`, `3`, `5`), mapped rating questions (`6`, `8`, `6`), yes/no questions (`4`, `4`, `3`), active departments (`11`, `5`, `5`), `rating_grade` color pipes (`3` rows), and `describe_issue_trigger` (`57` rows). |
| **P3-RO-03** | `GET/POST /api/login-ajax` | Unsupported `GET` (`405`), missing credentials (`400`), unauthenticated `?action=session` (`200`), and negative wrong-password/cross-hospital checks | **PARTIAL PASS** *(No-DB guards `PASS`; DB-backed negative `401` `BLOCKED` by missing `.env`; `hospital_admin` login `NOT EXECUTED`)* | Handler: `405` (`GET`), `400` (`POST {}`), `200` (`?action=session`)<br>DB negative `401`: `BLOCKED` | None | Real handler checks returned `405` (`"Method Not Allowed"`), `400` (`"Username and password are required"`), and `200` (`portalAuthenticated: false, adminAuthenticated: false`). Live SQL confirmed `3` active `hospital_admin` accounts (`sha256_legacy`) and `0` modifications. Existing `hospital_admin` login was **`NOT EXECUTED`** to avoid `UPDATE` hash upgrade. |
| **P3-RO-04** | `GET/POST /api/login-ajax` (`SUPER_ADMIN`) | `SUPER_ADMIN` session inspection with `admin`-scope vs `portal`-scope JWTs (`?action=session`) + live `POST` password verification | **PARTIAL PASS** *(Session JWT verification `PASS`; live password `POST` `BLOCKED`)* | Handler `?action=session`: `200` (`adminAuthenticated: true` for `scope:'admin'`, `false` for `scope:'portal'`)<br>Live `POST`: `BLOCKED` | None | Confirmed in-process via ephemeral test secret: `scope: 'admin'` decoded `role: 'SUPER_ADMIN'`, `adminAuthenticated: true`; `scope: 'portal'` gave `portalAuthenticated: true, adminAuthenticated: false`. Live SQL verified `system_admin` (`id=1`, `SUPER_ADMIN`, `Active`, `bcrypt` hash — `needsUpgrade = false`, meaning zero DB writes on login). Live `POST` login `BLOCKED` without `.env` `DATABASE_URL` and plaintext `system_admin` credential. |
| **P3-RO-05** | `GET /api/get-patient` | Unauthenticated `401`, missing UHID `400`, same-hospital lookup vs cross-hospital isolation (`403`) & unknown UHID | **PARTIAL PASS** *(Handler `401`/`400` + Live SQL `PASS`; HTTP `200`/`403` via `pg` `BLOCKED` by missing `.env`)* | Handler: `401` (unauth), `400` (missing `uhid`)<br>Handler `200`/`403`: `BLOCKED` | None | Real handler enforced `401` (`"Authentication required to look up patient details."`) and `400` (`"Valid UHID is required."`) prior to DB lookup. Live SQL for Hospital `1` sample `patient_id = 186` returned `1` match in Hospital `1`, `0` in Hospital `2`, and `0` for `'NONEXISTENT-PHASE3-UHID'`. |
| **P3-RO-06** | `GET /api/get-responses` | Missing `hospital_id` (`400`), hospital isolation counts, `schemaCaps`, unauthenticated `401` & cross-hospital `403` | **PARTIAL PASS** *(Handler `400` + Live SQL `PASS`; Handler `401`/`403`/`200` via `pg` `BLOCKED` by missing `.env`)* | Handler: `400` (empty `hospital_id`)<br>Handler `401`/`403`/`200`: `BLOCKED` | None | Handler with `{}` returned `400`. Live SQL confirmed `schemaCaps` (`has_ratings_sub_id: false`, `has_sub_visit_cols: false`, `has_ref_sub_id: false`) and exact isolated submission counts joined with `patient`: Hospital `1 = 108`, Hospital `2 = 42`, Hospital `3 = 23` (`173` total). *(Note: `get-responses.js:19` resolves hospital from DB before calling `requireAdminAuth`, so unauthenticated calls with `?hospital_id=1` require `DATABASE_URL` to reach `401`.)* |
| **P3-RO-07** | `GET/POST /api/save-office-use` | Unsupported `GET` (`405`), unauthenticated `401`, missing `submission_id` (`400`), missing submission `404` & cross-hospital `403` | **PARTIAL PASS** *(Handler `405`/`401`/`400` + Live SQL `PASS`; DB `404`/`403` via `pg` `BLOCKED` by missing `.env`)* | Handler: `405` (`GET`), `401` (unauth), `400` (empty body w/ JWT)<br>DB `404`/`403`: `BLOCKED` | None | Real handler enforced `405`, `401` (`"Authentication required. Please log in as an administrator."`), and `400` (`"Missing valid submission ID or UHID."`) before DB access. Live SQL verified `submission_id = 999999` returns `0` rows (`404` target) and `submission_id = 178` belongs to `hospital_id = 2` (`403` cross-hospital target for Hospital `1` admin). |
| **P3-RO-08** | `GET/POST /api/save-questions`, `GET/POST /api/save-branding`, `GET /api/submit-feedback` | Unsupported `GET` (`405`), empty `hospital_id` (`400`), unauthenticated `401` & cross-hospital `403` | **PARTIAL PASS** *(Handler `405`/`400` `PASS`; DB-backed `401`/`403` `BLOCKED` by missing `.env`)* | Handler: `405` (`GET` on all 3), `400` (`POST {}` on `save-questions` & `save-branding`)<br>DB `401`/`403`: `BLOCKED` | None | Real handlers returned `405` (`"Method Not Allowed"`) on `GET` for `save-questions`, `save-branding`, and `submit-feedback`, and `400` (`"Valid hospital identifier is required."`) when `hospital_id` was omitted. *(Note: both `save-questions.js:26` and `save-branding.js:23` call `resolveHospitalIdFromDb` before `requireAdminAuth`, so `401`/`403` with `?hospital_id=1` requires `DATABASE_URL`.)* |

---

## 3. Phase 3A.1 — Environment Safety Audit & Local Configuration Checklist

### Step 1: Environment Safety Audit (`PASS`)
- **Git Ignore Verification:** [.gitignore](file:///c:/xampp/htdocs/HMS_V6.6/.gitignore#L4-L5) defines `.env*` and `!.env.example`. Verified with `git check-ignore -v` that `.env`, `.env.local`, and `.env.production` all match `.gitignore:4:.env*` and will not be staged or committed.
- **Required Variables Identified:**
  - **Database ([api/_lib/db.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/db.js#L8-L47)):** Either `DATABASE_URL` **or** (`DB_HOST`, `DB_USER`, `DB_PASS`, plus optional `DB_PORT` default `5432` and `DB_NAME` default `postgres`). All connections enable TLS (`ssl: { rejectUnauthorized: false }`).
  - **Authentication ([api/_lib/auth.js](file:///c:/xampp/htdocs/HMS_V6.6/api/_lib/auth.js#L83-L93)):** `JWT_SECRET` (minimum `16` chars; `32+` chars recommended in production).
- **Runtime Env Loading Note:** `dotenv` is not installed in [package.json](file:///c:/xampp/htdocs/HMS_V6.6/package.json). Local environment runs on Node `v24.14.0` load `.env` directly via `node --env-file=.env` without adding dependencies.

### Step 2: Local Configuration Checklist (User Action Required Locally)
Create `C:\xampp\htdocs\HMS_V6.6\.env` locally (do **not** paste passwords or secrets into chat):
- Copy `DB_HOST`, `DB_PORT`, `DB_NAME`, and `DB_USER` from Supabase Dashboard (**Project `HMS` / `oeithmuipahqhaoznznd` -> Connect -> Session Pooler**, region `ap-northeast-1`, port `5432`, user format `postgres.oeithmuipahqhaoznznd` — or direct `db.oeithmuipahqhaoznznd.supabase.co` if IPv6 is available; Session Pooler works over IPv4 and supports `pg` connection pooling & transaction locks).
- Optionally use a **read-only PostgreSQL role** for `P3-RO-*` verification if preferred, or standard `postgres.oeithmuipahqhaoznznd`.
- Set `DB_PASS` (or single `DATABASE_URL`) and a `32+` character `JWT_SECRET` locally in `.env`.
- **Pending Steps 3–4 (`BLOCKED` awaiting local `.env`):** Once saved locally, Steps 3–4 will test read-only connectivity (`SELECT current_database(), version()`) and execute all `6` DB-backed read-only API handler roundtrips (`get-hospitals`, `get-questions`, `get-patient`, `get-responses`, negative/session auth, and `401`/`403`/`404`/`405` isolation) without touching `hospital_admin` accounts.

---

## 4. Observations & Behavioral Findings

1. **Auth Ordering Nuance (`get-responses.js`, `save-questions.js`, `save-branding.js`):**
   - Unlike [api/get-patient.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-patient.js#L24-L47) and [api/save-office-use.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-office-use.js#L20-L36) (which run JWT authentication before querying PostgreSQL), [api/get-responses.js](file:///c:/xampp/htdocs/HMS_V6.6/api/get-responses.js#L19-L28), [api/save-questions.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-questions.js#L26-L34), and [api/save-branding.js](file:///c:/xampp/htdocs/HMS_V6.6/api/save-branding.js#L23-L31) execute `resolveHospitalIdFromDb(query, ...)` *before* `requireAdminAuth(...)`. Consequently, supplying `?hospital_id=1` without a token hits `getPool()` first (returning `400`/`500` if DB is unconfigured) instead of failing fast at `401`. *(Reported as observation only; no code modified during Phase 3A.)*
2. **Legacy `hospital_admin` Protection Verified:**
   - All `3` `hospital_admin` rows (`id = 1, 2, 3`) still retain `sha256_legacy` format cleanly (`0` accounts touched during Phase 3A).
3. **Production Database Integrity Confirmed Unchanged:**
   - Zero `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, or DDL statements ran. Patient (`136`), submission (`173`), hospital (`3`), rating (`1016`), and admin (`3` + `1`) records remain identical.

---

## 5. Next Steps & How to Unblock Full Handler-to-DB Execution

To finish the remaining **DB-backed `pg` roundtrips** in `P3-RO-01`–`P3-RO-08`:
1. Enter `DATABASE_URL` (or `DB_HOST` + `DB_PORT` + `DB_NAME` + `DB_USER` + `DB_PASS`) and `JWT_SECRET` locally into `C:\xampp\htdocs\HMS_V6.6\.env` (git-ignored) pointing to **`HMS` (`oeithmuipahqhaoznznd`)** — never paste secrets into chat or documentation.
2. Reply once saved locally so Steps 3–4 of Phase 3A.1 can verify PostgreSQL connectivity (`SELECT`) and execute the remaining read-only `api/*.js` tests (`P3-RO-01`–`P3-RO-08`) without touching `hospital_admin` accounts.

**Status:** Phase 3A.1 Steps 1–2 completed (`0` failures, `0` database mutations). **Awaiting your local `.env` setup before running Steps 3–4.**
