-- =========================================================================
-- HMS Patient Feedback System — Database Cleanup & Auth Migration Script
-- Purpose:
--   1. Drop unused duplicate legacy tables (feedbacks, patients, hospitals)
--   2. Update hospital_admin & system_admin with bcrypt password hashes and
--      standard usernames so api/login-ajax.js uses DB-only authentication.
-- Run this once in the Supabase SQL Editor on existing databases.
-- =========================================================================

BEGIN;

-- 1. Safely remove unused duplicate plural tables (no active API queries them)
DROP TABLE IF EXISTS public.feedbacks CASCADE;
DROP TABLE IF EXISTS public.patients CASCADE;
DROP TABLE IF EXISTS public.hospitals CASCADE;

-- 2. Sync hospital_admin accounts with bcrypt hashes
UPDATE public.hospital_admin
SET
  username = 'admin_apollo',
  mobile = COALESCE(mobile, '9402654235'),
  password_hash = '$2b$10$LpJBNhICnJtlSZlu1stQKuzV54vyKukJCOa.mb6AOUPYPlu2KWy4u',
  status = 'Active',
  updated_at = NOW()
WHERE hospital_id = 1;

UPDATE public.hospital_admin
SET
  username = 'admin_city',
  mobile = COALESCE(mobile, '9116155940'),
  password_hash = '$2b$10$zEoDCDGDEevZrPD7cENXKejH6CNSQ0pvE2aSDRiaVDzRL2q/4cCqO',
  status = 'Active',
  updated_at = NOW()
WHERE hospital_id = 2;

UPDATE public.hospital_admin
SET
  username = 'admin_govt',
  mobile = COALESCE(mobile, '9781618495'),
  password_hash = '$2b$10$1Gaoa0ZueHYsYdDfz73iFuyiNct8wa.xQFkll5uRLdZJMGXV5kHI2',
  status = 'Active',
  updated_at = NOW()
WHERE hospital_id = 3;

-- 3. Sync system_admin bcrypt hash
UPDATE public.system_admin
SET
  password_hash = '$2b$10$MGEZ1dtSDhP8.wDjNfWLBeq1mrkf46KmJhToIc3AtSYqA7.PZYjqC',
  status = 'Active',
  updated_at = NOW()
WHERE LOWER(username) = 'admin' OR LOWER(email) = 'admin@hospitalfeedback.com';

COMMIT;
