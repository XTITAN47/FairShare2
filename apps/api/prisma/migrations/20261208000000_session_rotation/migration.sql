-- One session row per signed-in device. The refresh token rotates in place and the
-- previous hash is kept so a replayed (stolen) token can be detected.
DROP INDEX "Session_familyId_idx";
ALTER TABLE "Session" DROP COLUMN "familyId",
ADD COLUMN "previousTokenHash" TEXT,
ADD COLUMN "rotatedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Session_previousTokenHash_key" ON "Session"("previousTokenHash");
