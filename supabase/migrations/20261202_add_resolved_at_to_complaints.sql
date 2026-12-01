-- ============================================================================
-- MIGRATION: Add resolved_at column to public.complaints & reload schema cache
-- Resolves: "Could not find the 'resolved_at' column of 'complaints' in the schema cache"
-- Safe to run standalone or multiple times (100% idempotent)
-- ============================================================================

ALTER TABLE public.complaints
ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

UPDATE public.complaints
SET resolved_at = COALESCE(resolved_at, updated_at, created_at)
WHERE status IN ('resolved', 'closed')
  AND resolved_at IS NULL;

NOTIFY pgrst, 'reload schema';
