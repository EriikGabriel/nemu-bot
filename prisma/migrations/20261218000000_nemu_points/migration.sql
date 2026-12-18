BEGIN;

CREATE TABLE "NemuPointsBalance" (
  "guildId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "balance" BIGINT NOT NULL DEFAULT 0 CHECK ("balance" >= 0),
  PRIMARY KEY ("guildId", "userId")
);

CREATE INDEX "NemuPointsBalance_guildId_balance_userId_idx"
  ON "NemuPointsBalance"("guildId", "balance" DESC, "userId");

-- Keep awards made during deployment on exactly one side of the backfill.
LOCK TABLE "CodegolfRound", "SidequestBoard", "SidequestProgress"
  IN SHARE ROW EXCLUSIVE MODE;

INSERT INTO "NemuPointsBalance" ("guildId", "userId", "balance")
SELECT board."guildId", progress."userId", SUM(progress."points")
FROM "SidequestProgress" AS progress
JOIN "SidequestBoard" AS board ON board.id = progress."boardId"
WHERE progress."completedAt" IS NOT NULL AND progress."points" > 0
GROUP BY board."guildId", progress."userId";

-- Bank the grades at rollover, before the round's answers are deleted.
CREATE FUNCTION nemu_credit_dev_round() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "NemuPointsBalance" ("guildId", "userId", "balance")
  SELECT OLD."guildId", answer."userId", SUM(answer."points")
  FROM "DevChallengeAnswer" AS answer
  WHERE answer."roundId" = OLD.id AND answer."points" > 0
  GROUP BY answer."userId"
  ORDER BY answer."userId"
  ON CONFLICT ("guildId", "userId") DO UPDATE
  SET "balance" = "NemuPointsBalance"."balance" + EXCLUDED."balance";
  RETURN OLD;
END;
$$;

CREATE TRIGGER nemu_points_dev_round BEFORE DELETE ON "CodegolfRound"
FOR EACH ROW EXECUTE FUNCTION nemu_credit_dev_round();

CREATE FUNCTION nemu_credit_sidequest_completion() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD."completedAt" IS NOT NULL THEN
      RETURN NEW;
    END IF;
  END IF;
  INSERT INTO "NemuPointsBalance" ("guildId", "userId", "balance")
  SELECT board."guildId", NEW."userId", NEW."points"
  FROM "SidequestBoard" AS board WHERE board.id = NEW."boardId"
  ON CONFLICT ("guildId", "userId") DO UPDATE
  SET "balance" = "NemuPointsBalance"."balance" + EXCLUDED."balance";
  RETURN NEW;
END;
$$;

CREATE TRIGGER nemu_points_sidequest_completion
AFTER INSERT OR UPDATE OF "completedAt" ON "SidequestProgress"
FOR EACH ROW WHEN (NEW."completedAt" IS NOT NULL AND NEW."points" > 0)
EXECUTE FUNCTION nemu_credit_sidequest_completion();

COMMIT;
