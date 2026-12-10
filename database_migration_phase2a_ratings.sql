-- =========================================================================
-- HMS 2.4 - Phase 2A Migration: Associate `ratings` with `feedback_submission`
-- =========================================================================
-- IMPORTANT:
--   - Do NOT execute automatically against production without review/backup.
--   - Preserves all existing historical `ratings` records untouched.
--   - Adds nullable `submission_id BIGINT` because legacy rows lack a recorded
--     submission foreign key and multiple repeat visits may share a `patient_id`.
--   - Historical rows where `submission_id IS NULL` are intentionally left
--     unresolved rather than heuristically guessed from `patient_id` or dates.
-- =========================================================================

BEGIN;

-- 1. Add nullable submission_id column to ratings (preserves all existing rows)
ALTER TABLE public.ratings
  ADD COLUMN IF NOT EXISTS submission_id BIGINT NULL;

-- 2. Add foreign key constraint linking ratings.submission_id -> feedback_submission.submission_id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_ratings_submission'
  ) THEN
    ALTER TABLE public.ratings
      ADD CONSTRAINT fk_ratings_submission
      FOREIGN KEY (submission_id)
      REFERENCES public.feedback_submission (submission_id)
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. Add index for efficient per-submission retrieval in /api/get-responses
CREATE INDEX IF NOT EXISTS idx_ratings_submission_id
  ON public.ratings USING btree (submission_id);

COMMIT;

-- =========================================================================
-- Diagnostic query (read-only) to inspect unresolved historical ratings:
--
-- SELECT COUNT(*) AS unresolved_rating_count
-- FROM public.ratings
-- WHERE submission_id IS NULL;
--
-- Application retrieval behavior:
--   - New submissions write ratings.submission_id explicitly.
--   - api/get-responses.js groups ratings by submission_id when non-null, and
--     falls back to patient_id matching ONLY for legacy rows with submission_id IS NULL.
-- =========================================================================
