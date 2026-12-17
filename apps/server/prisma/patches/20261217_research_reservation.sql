ALTER TABLE "parks"
  ADD COLUMN IF NOT EXISTS "researchReservation" JSONB;
