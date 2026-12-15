BEGIN;

ALTER TABLE "parks"
  ADD COLUMN IF NOT EXISTS "leaderId" TEXT;

CREATE TABLE IF NOT EXISTS "park_ride_venues" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "parkId" TEXT NOT NULL,
  "buildingId" TEXT NOT NULL,
  "dinosaurId" TEXT,
  "speciesId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT TRUE,
  "totalRiders" INTEGER NOT NULL DEFAULT 0,
  "totalGold" INTEGER NOT NULL DEFAULT 0,
  "nextAvailableAt" TIMESTAMP(3),
  "pendingReadyAt" TIMESTAMP(3),
  "pendingDinosaurId" TEXT,
  "pendingPrice" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "park_ride_venues_parkId_fkey" FOREIGN KEY ("parkId")
    REFERENCES "parks"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "park_ride_venues_buildingId_fkey" FOREIGN KEY ("buildingId")
    REFERENCES "buildings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "park_ride_venues_dinosaurId_fkey" FOREIGN KEY ("dinosaurId")
    REFERENCES "dinosaurs"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "park_ride_venues_buildingId_key"
  ON "park_ride_venues"("buildingId");
CREATE UNIQUE INDEX IF NOT EXISTS "park_ride_venues_dinosaurId_key"
  ON "park_ride_venues"("dinosaurId");
CREATE UNIQUE INDEX IF NOT EXISTS "park_ride_venues_parkId_speciesId_key"
  ON "park_ride_venues"("parkId", "speciesId");

COMMIT;
