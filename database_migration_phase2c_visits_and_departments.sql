-- =========================================================================
-- HMS 2.4 - Phase 2C Migration:
--   1. Store per-visit OP/IP fields on `feedback_submission`
--   2. Associate `referral` rows with `feedback_submission.submission_id`
--   3. Prevent duplicate active departments per hospital
-- =========================================================================
-- IMPORTANT:
--   - Do NOT execute automatically against production without review/backup.
--   - Preserves all existing `patient`, `feedback_submission`, `referral`,
--     and `department` records untouched.
--   - Legacy `feedback_submission` rows with NULL visit columns and legacy
--     `referral` rows with NULL `submission_id` are NOT heuristically guessed
--     when multiple submissions share a `patient_id`.
-- =========================================================================

BEGIN;

-- 1. Add nullable visit-specific columns to public.feedback_submission
ALTER TABLE public.feedback_submission
  ADD COLUMN IF NOT EXISTS visit_type CHARACTER VARYING(10) NULL,
  ADD COLUMN IF NOT EXISTS op_no CHARACTER VARYING(50) NULL,
  ADD COLUMN IF NOT EXISTS op_date DATE NULL,
  ADD COLUMN IF NOT EXISTS ip_no CHARACTER VARYING(50) NULL,
  ADD COLUMN IF NOT EXISTS admission_date DATE NULL,
  ADD COLUMN IF NOT EXISTS discharge_date DATE NULL;

-- 2. Add nullable submission_id column + FK + index to public.referral
ALTER TABLE public.referral
  ADD COLUMN IF NOT EXISTS submission_id BIGINT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_referral_submission'
  ) THEN
    ALTER TABLE public.referral
      ADD CONSTRAINT fk_referral_submission
      FOREIGN KEY (submission_id)
      REFERENCES public.feedback_submission (submission_id)
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_referral_submission_id
  ON public.referral USING btree (submission_id);

-- 3. Preflight check & unique index for active department names per hospital
--    Uses the exact normalization & active filter applied by application
--    lookups (hospital_id, LOWER(TRIM(department_name))) WHERE COALESCE(is_active, true) = true.
--    If active duplicates already exist, aborts cleanly with diagnostic details
--    identifying affected hospital_id and department names without deleting or
--    altering any existing department rows.
DO $$
DECLARE
  v_duplicates TEXT;
BEGIN
  SELECT STRING_AGG(
           FORMAT('hospital_id=%s department=%L (count=%s, ids=%s)',
                  COALESCE(hospital_id::TEXT, 'NULL'),
                  normalized_name,
                  row_count,
                  ids),
           '; '
         )
  INTO v_duplicates
  FROM (
    SELECT hospital_id,
           LOWER(TRIM(department_name)) AS normalized_name,
           COUNT(*) AS row_count,
           STRING_AGG(department_id::TEXT, ',' ORDER BY department_id ASC) AS ids
    FROM public.department
    WHERE COALESCE(is_active, true) = true
    GROUP BY hospital_id, LOWER(TRIM(department_name))
    HAVING COUNT(*) > 1
    ORDER BY hospital_id, normalized_name
  ) dup;

  IF v_duplicates IS NOT NULL THEN
    RAISE EXCEPTION
      'Migration aborted before creating idx_department_hospital_active_name_unique: duplicate active department names found [%]. Resolve duplicate active records manually before re-running.',
      v_duplicates;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_department_hospital_active_name_unique
  ON public.department (hospital_id, LOWER(TRIM(department_name)))
  WHERE COALESCE(is_active, true) = true;

COMMIT;

-- =========================================================================
-- Read-only diagnostic queries for review prior to optional backfill/cleanup:
--
-- 1) Multi-visit patients with legacy unresolved referrals:
--    SELECT r.patient_id, COUNT(DISTINCT fs.submission_id) AS submission_count
--    FROM public.referral r
--    JOIN public.feedback_submission fs ON fs.patient_id = r.patient_id
--    WHERE r.submission_id IS NULL
--    GROUP BY r.patient_id
--    HAVING COUNT(DISTINCT fs.submission_id) > 1;
--
-- 2) Pre-existing duplicate active department names (matches index & preflight):
--    SELECT hospital_id, LOWER(TRIM(department_name)) AS normalized_name,
--           COUNT(*) AS row_count,
--           ARRAY_AGG(department_id ORDER BY department_id ASC) AS ids
--    FROM public.department
--    WHERE COALESCE(is_active, true) = true
--    GROUP BY hospital_id, LOWER(TRIM(department_name))
--    HAVING COUNT(*) > 1;
-- =========================================================================
