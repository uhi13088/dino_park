BEGIN;

ALTER TABLE "currencies"
  ADD COLUMN IF NOT EXISTS "greatFigurePoints" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "parks"
  ADD COLUMN IF NOT EXISTS "themedExhibition" TEXT;

CREATE TABLE IF NOT EXISTS "great_figure_gp_grants" (
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "key" TEXT NOT NULL,
  "points" INTEGER NOT NULL,
  PRIMARY KEY ("userId", "key")
);

CREATE TABLE IF NOT EXISTS "great_figure_qualifications" (
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "figureId" TEXT NOT NULL,
  "qualifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId", "figureId")
);

CREATE TABLE IF NOT EXISTS "great_figure_activities" (
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON UPDATE CASCADE ON DELETE CASCADE,
  "key" TEXT NOT NULL,
  "subjectId" TEXT NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId", "key", "subjectId")
);

COMMIT;
