ALTER TABLE "repeat_synthesis_jobs"
  ADD COLUMN IF NOT EXISTS "recipeId" TEXT NOT NULL DEFAULT 'stegoceratops';

CREATE INDEX IF NOT EXISTS "repeat_synthesis_jobs_parkId_recipeId_sequence_idx"
  ON "repeat_synthesis_jobs" ("parkId", "recipeId", "sequence");
