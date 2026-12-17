CREATE TABLE "DevChallengeAnswer" (
  "roundId" TEXT NOT NULL REFERENCES "CodegolfRound"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "stage" INTEGER NOT NULL,
  "points" INTEGER NOT NULL,
  PRIMARY KEY ("roundId", "userId", "stage")
);
