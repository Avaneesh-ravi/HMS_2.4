# Hospital Management System (HMS) - Patient Feedback & Analytics Platform (V6.6)

[![Vercel Deployment](https://img.shields.io/badge/Vercel-Live-brightgreen?logo=vercel)](https://hms-2-4.vercel.app)
[![React 18](https://img.shields.io/badge/React-18-blue?logo=react)](https://reactjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind-CSS%20v4-38bdf8?logo=tailwindcss)](https://tailwindcss.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16+-336791?logo=postgresql)](https://www.postgresql.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Database-3ecf8e?logo=supabase)](https://supabase.com/)
[![Built with Google Antigravity IDE](https://img.shields.io/badge/Built%20with-Google%20Antigravity%20IDE-8a2be2?logo=google)](https://deepmind.google)

---

## 🚀 Built with Google Antigravity IDE

This application was engineered, architected, and refactored with the assistance of **Google Antigravity IDE** — Google DeepMind's advanced agentic AI pair programming environment.

---

## 🏥 Project Overview

The **Hospital Management System (HMS) Patient Feedback & Analytics Platform** is an enterprise-grade web application engineered to capture, aggregate, analyze, and act upon multi-departmental inpatient (IP) and outpatient (OP) patient experiences in real time.

It runs on a modern cloud-native serverless architecture:
- **Frontend**: React 18 + TypeScript + Vite SPA (`frontend_source/`, synced to `public/`).
- **Cloud Backend**: Hosted on **Vercel** with Node.js Serverless Functions (`api/*.js`) using JWT + `bcryptjs` authentication.
- **Cloud Database**: Managed **Supabase PostgreSQL** accessed securely via SSL connection pooling (`pg.Pool`).

---

## 📋 Standard Hospital Feedback Form Specification

The application digitizes the official 5-page hospital patient feedback & quality audit form:
1. **Patient Record**: UHID, Name, Age, Gender, Mobile, Email, Address, OP/IP numbers, OP/IP Dates, Admission & Discharge dates (conditional validation for OP and IP modes).
2. **Referral Source**: "What made you choose us?" (Self opinion, Ads, Friends/Family, Corporate, Referral Doctor).
3. **13 Department Rating Questions**: Reception, Admission, Billing, Doctor treatment, Nursing, Pharmacy, X-ray/Scan, Lab, Insurance, Food, Physiotherapy, Blood Bank, and Overall Service.
4. **Service & Hygiene Checkpoints**: Environmental Cleanliness, Treatment Cost Disclosure at Admission, and Recommendation Intent.
5. **Suggestions & Appreciation**: Patient remarks, Staff appreciation (Name & Department).
6. **For Office Use Only**: Complaint review, review date, corrective action, preventive action, and incharge sign-off (persisted with multi-tier storage across reloads).

---

## ✨ Key Features & Recent Enhancements

- **Bilingual Patient Feedback Wizard**: Real-time switching between **English** and **தமிழ் (Tamil)**.
- **Strict Conditional Validation**:
  - **OP Patients**: OP Number and OP Visit Date are mandatory before proceeding.
  - **IP Patients**: IP Number, Admission Date, and Discharge Date are mandatory before proceeding.
   - **Contact-field validation**: Email syntax is checked client-side. Mobile/email OTP UI is a mock flow only; no SMS/email delivery or server-side OTP verification is configured.
- **UHID Auto-Lookup**: JWT-authenticated patient identity verification via `/api/get-patient` pre-filling patient records cleanly per hospital.
- **Office Use Persistence Across Refresh**: Complete multi-layer persistence (`React state` + hospital-scoped `localStorage` + PostgreSQL `complaint_review` table) ensuring all 5 audit fields and `Resolved ✓` badges remain populated across page refreshes.
- **JWT Session Protection & Anti-Tampering**: URL parameters, UHID lookups, and admin API routes are strictly verified via signed HS256 JWTs (`HttpOnly` cookies + `Authorization: Bearer` headers) backed by `hospital_admin` and `system_admin` database tables (`bcryptjs`), preventing client-side tampering or cross-hospital access.
- **Distinct Hospital Admin Authentication**: Database-verified unique credentials per active hospital resolved dynamically from PostgreSQL with strict cross-hospital isolation (`401`/`403` enforcement).
- **Native Excel Unicode Export**: Zero mojibake Tamil export rendering clean fonts and star ratings in both Microsoft Excel on Windows and Google Sheets.
- **Dynamic Department Ratings**: Interactive 5-star scales and animated emoji rating cards.
- **Yes / No Service Inquiries**: Binary questions for cleanliness, cost transparency, and doctor treatment.
- **Office Use & Problem Resolution Action Log**: Quality officer workflow to log investigations, corrective actions, preventive policies, and incharge accountability.
- **Dynamic Survey Question Builder**: Add, edit, reorder (drag-and-drop), and manage bilingual labels for survey questions; saves persist through the hospital-scoped `/api/save-questions` route and are loaded from PostgreSQL.
- **Clean 3-Section Excel / CSV Export**: Structured report containing Department Ratings summary, Yes/No breakdown, and individual patient responses with office action logs.
- **100% Full-Width A4 Print Engine**: Clean executive print layout without sidebar interference.
- **Direct Admin Routing**: Direct access to the admin dashboard via `?view=admin` or `?admin=true`.

---

## 🛠️ Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend Framework** | React 18, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Sonner (Toasts) |
| **Interactivity** | `@dnd-kit/core`, `@dnd-kit/sortable` (Drag and Drop) |
| **Cloud Backend** | Vercel Serverless Functions (`api/*.js`), Node.js, `jsonwebtoken`, `bcryptjs` |
| **Cloud Database** | PostgreSQL (Hosted on Supabase with SSL pooling via `pg`) |
| **Build & Asset Sync** | Vite + `frontend_source/sync-dist.js` (Multi-target asset synchronization) |

---

## 📂 Project Directory Structure

```plaintext
HMS_V6.6/
├── api/                           # Vercel Serverless API Functions (Node.js)
│   ├── _lib/                      # Shared server helpers (auth.js, db.js, request.js, store.js)
│   ├── get-hospitals.js           # Hospital Profile & Branding Endpoint
│   ├── get-patient.js             # [Portal/Admin JWT] Patient Verification & UHID Lookup
│   ├── get-questions.js           # Dynamic Question Registry API
│   ├── get-responses.js           # [Admin JWT] Submissions & Complaint Review Fetch API
│   ├── login-ajax.js              # DB-only Auth, JWT Issuance, Session Check & Logout API
│   ├── save-branding.js           # [Admin JWT] Hospital Branding Save API
│   ├── save-office-use.js         # [Admin JWT] Office Complaint Resolution & Actions API
│   ├── save-questions.js          # [Admin JWT] Dynamic Question CRUD API
│   └── submit-feedback.js         # Patient Feedback Submission Ingestion API
├── frontend/                      # Compiled Production Assets (Synced from Vite)
├── frontend_source/               # React + TypeScript Source Code
│   ├── src/
│   │   ├── app/
│   │   │   ├── components/
│   │   │   │   ├── admin/         # Modular Admin Subcomponents (Sidebar, Header, Modal)
│   │   │   │   ├── AdminDashboard.tsx   # Admin Coordinator Component
│   │   │   │   ├── HospitalSelection.tsx# Dynamic Hospital Picker & Portal Login Component
│   │   │   │   ├── EmojiRating.tsx, StarRating.tsx, FeedbackCard.tsx, etc.
│   │   │   │   └── WelcomePage.tsx      # Welcome Screen Component
│   │   │   └── App.tsx            # Patient Feedback Wizard Coordinator
│   │   ├── services/              # API Client, Print & Export Logic
│   │   │   ├── api.service.ts     # Auth headers & HTTP Client
│   │   │   ├── export.service.ts  # Structured CSV/Excel Export Engine
│   │   │   ├── printService.ts    # A4 Full-Width Print Generator
│   │   │   └── index.ts
│   │   ├── types/                 # Shared TypeScript Type Definitions
│   │   └── styles/                # CSS & Print Style Rules
│   └── sync-dist.js               # Build-time multi-target asset sync script
├── public/                        # Static Assets & Public Index (served by Vercel)
├── .env.example                   # Required Environment Variables template
├── database_schema.sql            # Base definitions for 18 canonical PostgreSQL tables
├── docs/                          # Project audit, legacy-table assessment & DB-role setup notes
├── tests/hms.test.mjs             # Automated repository test suite
├── AI_DEVELOPMENT_CONTEXT.md      # Architecture, invariants & AI prompt guide
├── TOI_DOCUMENT.md                # Official Transfer of Information (TOI) Handover Manual
├── TEST_REPORTS_AND_CORRECTIONS.md# Complete QA Defect Tracking & Resolution Matrix
├── vercel.json                    # Vercel Routing & Serverless Configuration
└── README.md                      # Project Documentation (This File)
```

---

## 🔰 Complete Beginner's Guide: Running on Another Computer

Follow this step-by-step guide to set up, run, and deploy this project from scratch on any new computer.

### Step 1: Install Required Software on the Computer
1. **Node.js (LTS Version)**:
   - Download and install Node.js (v18 or higher) from [nodejs.org](https://nodejs.org/).
   - Verify in terminal:
     ```bash
     node -v
     npm -v
     ```
2. **Git**:
   - Download and install Git from [git-scm.com](https://git-scm.com/).
3. **VS Code (Optional)**: Download from [code.visualstudio.com](https://code.visualstudio.com/).

---

### Step 2: Supabase Database Setup (Cloud PostgreSQL)

1. **Create a Supabase Account**:
   - Go to [supabase.com](https://supabase.com/) and click **Start your project** (Sign up with GitHub or Email).
2. **Create a New Project**:
   - Click **New Project**.
   - **Name**: `hms-database` (or any name).
   - **Database Password**: Set a strong password and **save it securely**.
   - **Region**: Select the region closest to you (e.g., `South Asia (Mumbai)` or `Singapore`).
   - Click **Create new project** and wait ~2 minutes for initialization.
3. **Prepare the Database**:
   - In your Supabase project dashboard, click **SQL Editor** from the left menu.
   - Click **New query**.
   - Review [`database_schema.sql`](./database_schema.sql), which defines the 18 canonical table structures. It contains no seed data and is not a complete deployment bootstrap: sequences, runtime constraints/indexes, RLS policies, and database grants must be provisioned through an approved environment-specific setup.
   - Use a dedicated non-production database for initial setup and verification. This repository does not include historical migration scripts or a patient-data dump; do not substitute production data or credentials.
4. **Get Database Connection Details**:
   - In Supabase, go to **Project Settings (gear icon)** $\rightarrow$ **Database**.
   - Under **Connection parameters**, note down:
     - **Host**: (e.g., `aws-0-ap-northeast-1.pooler.supabase.com`)
     - **Port**: `5432` (or `6543`)
     - **Database**: `postgres`
     - **User**: `postgres.[PROJECT-REF]`
     - **Password**: Your database password.

---

### Step 3: Clone and Configure the Project Locally

1. **Clone the Repository**:
   ```bash
   git clone https://github.com/Avaneesh-ravi/HMS_2.4.git
   cd HMS_2.4
   ```

2. **Configure Environment Variables**:
   - Copy [`.env.example`](./.env.example) to `.env` in the repository root and fill in your Supabase PostgreSQL details and `JWT_SECRET` (never commit `.env` or hardcode credentials in [`api/_lib/db.js`](./api/_lib/db.js)):
     ```env
     DB_HOST=aws-0-ap-northeast-1.pooler.supabase.com
     DB_PORT=5432
     DB_NAME=postgres
     DB_USER=postgres.your_project_ref
     DB_PASS=your_supabase_database_password
     JWT_SECRET=your_long_random_jwt_secret
     ```

3. **Install Dependencies & Run Locally**:
   ```bash
   # Install root serverless dependencies (pg, jsonwebtoken, bcryptjs)
   npm install

   # Install frontend packages
   npm --prefix frontend_source install

   # Start the frontend dev server (or `vercel dev` for full API + frontend)
   npm --prefix frontend_source run dev
   ```
   - Open your browser at `http://localhost:5173/` (or `http://localhost:3000/` when using `vercel dev`).

4. **Build Production Assets**:
   ```bash
   npm run build
   ```
   *This compiles the React code in `frontend_source/` and syncs assets to `frontend/` and `public/`.*

---

### Step 4: Vercel Cloud Deployment Setup

1. **Sign Up on Vercel**:
   - Go to [vercel.com](https://vercel.com/) and sign in with your GitHub account.
2. **Import Repository**:
   - Click **Add New...** $\rightarrow$ **Project**.
   - Select your cloned repository `HMS_2.4`.
3. **Configure Environment Variables in Vercel**:
   - Before clicking Deploy, expand the **Environment Variables** section.
   - Configure separate database credentials and `JWT_SECRET` values for **Preview** and **Production**; do not point Preview at production data.
   - Add the following keys:
     | Name | Value |
     |---|---|
     | `DB_HOST` | Your Supabase Host (e.g. `aws-0-ap-northeast-1.pooler.supabase.com`) |
     | `DB_PORT` | `5432` |
     | `DB_NAME` | `postgres` |
     | `DB_USER` | Your Supabase User (`postgres.<project_ref>`) |
     | `DB_PASS` | Your Supabase Database Password |
     | `JWT_SECRET` | Strong random 32+ character signing key |
4. **Deploy**:
   - Click **Deploy**. Vercel will build the project and provide a live URL (e.g., `https://hms-2-4.vercel.app`).

---

## ❓ Frequently Asked Questions & Troubleshooting

### 1. "Office Use details disappearing after refresh"
- **Status**: **Fixed in V6.6**. The application now uses synchronized multi-tier persistence across React memory, `localStorage.hms_saved_office_use`, `localStorage.hms_new_submissions`, and Supabase `complaint_review` table.

### 2. "Database connection error / Connection timeout"
- **Fix**: Ensure your computer has active internet access to reach Supabase and verify `DB_HOST`, `DB_USER`, `DB_PASS`, and `JWT_SECRET` are set in `.env` (local) or Vercel Environment Variables (cloud).

### 3. "Port 5173 is already in use"
- **Fix**: Vite will automatically switch to port 5174 (`http://localhost:5174/`). Or stop existing Node processes in Task Manager.

### 4. "Changes in frontend_source are not reflecting"
- **Fix**: Run `npm run build` at the repository root so `sync-dist.js` updates `frontend/` and `public/`.

---

## 🧪 QA Test Reports & Defect Resolution Document
For a complete matrix of all 35 QA defect tickets, repro steps, root cause analyses, and implemented technical fixes, refer to:
📄 **[`TEST_REPORTS_AND_CORRECTIONS.md`](./TEST_REPORTS_AND_CORRECTIONS.md)**

---

## 📖 Handover & Knowledge Transfer (TOI)
For architecture details, ER diagrams, data flow diagrams, and deep maintenance guides, refer to:
📄 **[`TOI_DOCUMENT.md`](./TOI_DOCUMENT.md)**
