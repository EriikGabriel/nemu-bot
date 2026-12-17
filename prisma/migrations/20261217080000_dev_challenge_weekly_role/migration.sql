ALTER TABLE "CodegolfGame"
  ADD COLUMN "winnerRoleId" TEXT,
  ADD COLUMN "winnerUserId" TEXT,
  ADD COLUMN "awardedRoleId" TEXT,
  ADD COLUMN "awardedUserId" TEXT;

ALTER TABLE "DevChallengeAnswer"
  ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
