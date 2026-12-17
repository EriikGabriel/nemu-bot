ALTER TABLE "SidequestSettings"
  ADD COLUMN "monthlyRoleId" TEXT,
  ADD COLUMN "annualFirstRoleId" TEXT,
  ADD COLUMN "annualSecondRoleId" TEXT,
  ADD COLUMN "annualThirdRoleId" TEXT;

ALTER TABLE "SidequestBoard"
  ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "publishedRevision" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "SidequestMissionOverride" (
  "guildId" TEXT NOT NULL,
  "week" TEXT NOT NULL,
  "slot" INTEGER NOT NULL,
  "mission" JSONB,
  PRIMARY KEY ("guildId", "week", "slot")
);

CREATE TABLE "SidequestAward" (
  "guildId" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "winners" TEXT[] NOT NULL,
  PRIMARY KEY ("guildId", "period")
);

CREATE TABLE "SidequestRoleGrant" (
  "guildId" TEXT NOT NULL,
  "place" TEXT NOT NULL,
  "roleId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  PRIMARY KEY ("guildId", "place")
);
