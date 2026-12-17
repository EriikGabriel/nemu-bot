CREATE TABLE "CodegolfGame" (
  "guildId" TEXT PRIMARY KEY,
  "channelId" TEXT NOT NULL
);

CREATE TABLE "CodegolfRound" (
  "id" TEXT PRIMARY KEY,
  "guildId" TEXT NOT NULL UNIQUE REFERENCES "CodegolfGame"("guildId") ON DELETE CASCADE ON UPDATE CASCADE,
  "month" TEXT NOT NULL,
  "cursor" INTEGER NOT NULL,
  "challenge" JSONB NOT NULL,
  "votingAt" TIMESTAMP(3) NOT NULL,
  "closesAt" TIMESTAMP(3) NOT NULL,
  "messageId" TEXT,
  "messageChannelId" TEXT,
  "messagePhase" TEXT
);

CREATE TABLE "CodegolfSubmission" (
  "id" TEXT PRIMARY KEY,
  "roundId" TEXT NOT NULL REFERENCES "CodegolfRound"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "language" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "bytes" INTEGER NOT NULL
);

CREATE UNIQUE INDEX "CodegolfSubmission_roundId_userId_key" ON "CodegolfSubmission"("roundId", "userId");

CREATE TABLE "CodegolfVote" (
  "roundId" TEXT NOT NULL REFERENCES "CodegolfRound"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "submissionId" TEXT NOT NULL,
  PRIMARY KEY ("roundId", "userId")
);
