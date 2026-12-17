CREATE TABLE "SidequestSettings" (
  "guildId" TEXT PRIMARY KEY,
  "channelId" TEXT NOT NULL
);

CREATE TABLE "SidequestBoard" (
  "id" TEXT PRIMARY KEY,
  "guildId" TEXT NOT NULL REFERENCES "SidequestSettings"("guildId") ON DELETE CASCADE ON UPDATE CASCADE,
  "week" TEXT NOT NULL,
  "closesAt" TIMESTAMP(3) NOT NULL,
  "missions" JSONB NOT NULL,
  "messageId" TEXT,
  "messageChannel" TEXT
);

CREATE UNIQUE INDEX "SidequestBoard_guildId_week_key" ON "SidequestBoard"("guildId", "week");

CREATE TABLE "SidequestProgress" (
  "boardId" TEXT NOT NULL REFERENCES "SidequestBoard"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL,
  "slot" INTEGER NOT NULL,
  "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  "points" INTEGER NOT NULL DEFAULT 0,
  "tally" JSONB NOT NULL,
  PRIMARY KEY ("boardId", "userId", "slot")
);

CREATE INDEX "SidequestProgress_completedAt_idx" ON "SidequestProgress"("completedAt");
