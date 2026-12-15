-- Carry one or two thirds of a gold across offline checkouts, including on old saves.
ALTER TABLE "park_ride_venues" ADD COLUMN IF NOT EXISTS "offlineThirds" INTEGER NOT NULL DEFAULT 0 CHECK ("offlineThirds" BETWEEN 0 AND 2);
