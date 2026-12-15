BEGIN;

ALTER TABLE "scout_assignments" ADD COLUMN IF NOT EXISTS "reservedSlot" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "scout_assignments_reservedSlot_key"
    ON "scout_assignments"("reservedSlot");

COMMIT;
