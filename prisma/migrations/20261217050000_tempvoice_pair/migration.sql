ALTER TABLE "TempVoiceChannel"
  ADD COLUMN "pairTopic" TEXT,
  ADD COLUMN "pairTechnology" TEXT,
  ADD COLUMN "pairGoal" TEXT,
  ADD COLUMN "pairUrl" TEXT,
  ADD COLUMN "pairStartedAt" TIMESTAMP(3);
