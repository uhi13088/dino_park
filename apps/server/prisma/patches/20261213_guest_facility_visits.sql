-- In-progress guest visits survive reconnects and offline settlement.
ALTER TABLE "parks" ADD COLUMN IF NOT EXISTS "guestFacilityVisits" JSONB;
