BEGIN;
-- Backfill once. Later reports advance mobility and response only.
ALTER TABLE "scouts" ADD COLUMN IF NOT EXISTS "searchLevel" INTEGER;
UPDATE "scouts" SET "searchLevel" = CASE
  WHEN "experience" >= 15 THEN 3 WHEN "experience" >= 5 THEN 2 ELSE 1
END WHERE "searchLevel" IS NULL;
ALTER TABLE "scouts" ALTER COLUMN "searchLevel" SET DEFAULT 1,
  ALTER COLUMN "searchLevel" SET NOT NULL,
  ADD COLUMN IF NOT EXISTS "trainingEndsAt" TIMESTAMP(3);
ALTER TABLE "scout_assignments" ADD COLUMN IF NOT EXISTS "discovery" JSONB;
COMMIT;
