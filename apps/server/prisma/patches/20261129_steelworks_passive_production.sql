CREATE TABLE IF NOT EXISTS "passive_production" (
  "buildingId" TEXT PRIMARY KEY REFERENCES "buildings"("id") ON DELETE CASCADE,
  "checkpointAt" TIMESTAMP(3) NOT NULL,
  "progress" DOUBLE PRECISION NOT NULL DEFAULT 0
);

INSERT INTO "passive_production" ("buildingId", "checkpointAt")
SELECT "id", CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
FROM "buildings"
WHERE "typeId" = 'production-metal-workshop' AND "status" = 'ACTIVE'
ON CONFLICT ("buildingId") DO NOTHING;
