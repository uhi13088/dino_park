ALTER TABLE "parks"
  ADD COLUMN IF NOT EXISTS "miraConstructionQueue" JSONB;
