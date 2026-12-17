BEGIN;
-- Existing lineages keep their original names and idle PNGs.
ALTER TABLE "experimental_hybrid_lineages"
  ADD COLUMN IF NOT EXISTS "generatedName" TEXT,
  ADD COLUMN IF NOT EXISTS "characterSheet" BYTEA,
  ADD COLUMN IF NOT EXISTS "sheetReadyAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "modelGlb" BYTEA,
  ADD COLUMN IF NOT EXISTS "modelReadyAt" TIMESTAMP(3);
CREATE UNIQUE INDEX IF NOT EXISTS "experimental_hybrid_lineages_generatedName_key"
  ON "experimental_hybrid_lineages" ("generatedName");
COMMIT;
