BEGIN;

ALTER TABLE "parks"
  ADD COLUMN IF NOT EXISTS "leaderSelectedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "mateoFirstVenueBuilt" BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE "parks" SET "leaderSelectedAt" = CURRENT_TIMESTAMP
WHERE "leaderId" IS NOT NULL AND "leaderSelectedAt" IS NULL;

UPDATE "parks" AS park SET "mateoFirstVenueBuilt" = TRUE
WHERE park."leaderId" = 'mateo' AND (
  EXISTS (SELECT 1 FROM "park_ride_venues" AS venue WHERE venue."parkId" = park."id")
  OR EXISTS (
    SELECT 1 FROM "transactions" AS receipt
    WHERE receipt."userId" = park."userId" AND receipt."amount" < 0
      AND receipt."reason" IN ('시설 건설 · 공룡 탑승 체험관', '시설 건설 · 공룡 탑승 체험장')
  )
);

COMMIT;
