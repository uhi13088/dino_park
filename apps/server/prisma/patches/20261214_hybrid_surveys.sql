BEGIN;
CREATE TABLE IF NOT EXISTS "hybrid_survey_plans" (
  "id" TEXT PRIMARY KEY,
  "parkId" TEXT NOT NULL REFERENCES "parks"("id") ON DELETE CASCADE,
  "activeSlot" TEXT UNIQUE,
  "requestId" TEXT NOT NULL,
  "scoutId" TEXT NOT NULL,
  "selection" JSONB NOT NULL,
  "itinerary" JSONB NOT NULL,
  "prepaid" INTEGER NOT NULL,
  "refund" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("parkId", "requestId")
);
COMMIT;
