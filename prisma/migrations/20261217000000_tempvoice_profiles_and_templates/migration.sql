ALTER TABLE "TempVoiceSystem" ADD COLUMN "roomSequence" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "TempVoiceTemplate" ADD COLUMN "inheritVoiceSettings" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "TempVoiceProfile" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "userLimit" INTEGER NOT NULL,
    "bitrate" INTEGER NOT NULL,
    "privacy" TEXT NOT NULL,
    CONSTRAINT "TempVoiceProfile_pkey" PRIMARY KEY ("guildId", "userId")
);
