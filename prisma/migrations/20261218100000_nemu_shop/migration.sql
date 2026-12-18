BEGIN;

LOCK TABLE "CodegolfRound", "SidequestProgress" IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE "NemuPointsBalance" ADD COLUMN "earned" BIGINT NOT NULL DEFAULT 0 CHECK ("earned" >= 0);
UPDATE "NemuPointsBalance" SET "earned" = "balance";
CREATE INDEX "NemuPointsBalance_guildId_earned_userId_idx"
  ON "NemuPointsBalance"("guildId", "earned" DESC, "userId");

CREATE OR REPLACE FUNCTION nemu_credit_dev_round() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "NemuPointsBalance" ("guildId", "userId", "balance", "earned")
  SELECT OLD."guildId", answer."userId", SUM(answer."points"), SUM(answer."points")
  FROM "DevChallengeAnswer" AS answer
  WHERE answer."roundId" = OLD.id AND answer."points" > 0
  GROUP BY answer."userId"
  ORDER BY answer."userId"
  ON CONFLICT ("guildId", "userId") DO UPDATE SET
    "balance" = "NemuPointsBalance"."balance" + EXCLUDED."balance",
    "earned" = "NemuPointsBalance"."earned" + EXCLUDED."earned";
  RETURN OLD;
END;
$$;

CREATE OR REPLACE FUNCTION nemu_credit_sidequest_completion() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."completedAt" IS NOT NULL THEN
      RETURN NEW;
    END IF;
  END IF;
  INSERT INTO "NemuPointsBalance" ("guildId", "userId", "balance", "earned")
  SELECT board."guildId", NEW."userId", NEW."points", NEW."points"
  FROM "SidequestBoard" AS board WHERE board.id = NEW."boardId"
  ON CONFLICT ("guildId", "userId") DO UPDATE SET
    "balance" = "NemuPointsBalance"."balance" + EXCLUDED."balance",
    "earned" = "NemuPointsBalance"."earned" + EXCLUDED."earned";
  RETURN NEW;
END;
$$;

CREATE TABLE "NemuShopOrder" (
  "id" TEXT PRIMARY KEY,
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('ticket', 'request', 'steam')),
  "price" INTEGER NOT NULL CHECK ("price" > 0),
  "detail" TEXT,
  "movie" JSONB,
  "awardPeriod" TEXT,
  "pollId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "fulfilledAt" TIMESTAMP(3),
  "fulfilledBy" TEXT,
  CHECK (("kind" = 'steam') = ("awardPeriod" IS NOT NULL)),
  CHECK (("kind" = 'ticket') = ("movie" IS NOT NULL)),
  CHECK (("kind" = 'request') = ("detail" IS NOT NULL))
);

CREATE UNIQUE INDEX "NemuShopOrder_guildId_awardPeriod_key" ON "NemuShopOrder"("guildId", "awardPeriod");
CREATE UNIQUE INDEX "NemuShopOrder_open_ticket_key" ON "NemuShopOrder"("guildId")
  WHERE "kind" = 'ticket' AND "fulfilledAt" IS NULL;
CREATE INDEX "NemuShopOrder_guildId_userId_createdAt_idx" ON "NemuShopOrder"("guildId", "userId", "createdAt");
CREATE INDEX "NemuShopOrder_guildId_fulfilledAt_createdAt_idx" ON "NemuShopOrder"("guildId", "fulfilledAt", "createdAt");
CREATE INDEX "NemuShopOrder_pollId_idx" ON "NemuShopOrder"("pollId");

COMMIT;
