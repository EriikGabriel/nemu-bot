-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "TempVoiceType" AS ENUM ('GAMES', 'QUARTINHOS');

-- CreateTable
CREATE TABLE "Birthday" (
    "userId" TEXT NOT NULL,
    "day" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "year" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Birthday_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "GuildConfig" (
    "guildId" TEXT NOT NULL,
    "birthdayChannelId" TEXT,
    "birthdayRoleId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuildConfig_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "TempVoiceSystem" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "deleteDelay" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TempVoiceSystem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TempVoiceJoinChannel" (
    "id" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "templateType" "TempVoiceType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "systemId" TEXT NOT NULL,

    CONSTRAINT "TempVoiceJoinChannel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TempVoiceTemplate" (
    "id" TEXT NOT NULL,
    "type" "TempVoiceType" NOT NULL,
    "nameTemplate" TEXT NOT NULL,
    "userLimit" INTEGER,
    "bitrate" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "systemId" TEXT NOT NULL,

    CONSTRAINT "TempVoiceTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TempVoiceChannel" (
    "id" TEXT NOT NULL,
    "systemId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "templateType" "TempVoiceType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TempVoiceChannel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Birthday_month_day_idx" ON "Birthday"("month", "day");

-- CreateIndex
CREATE UNIQUE INDEX "TempVoiceSystem_name_key" ON "TempVoiceSystem"("name");

-- CreateIndex
CREATE INDEX "TempVoiceSystem_guildId_idx" ON "TempVoiceSystem"("guildId");

-- CreateIndex
CREATE UNIQUE INDEX "TempVoiceJoinChannel_channelId_key" ON "TempVoiceJoinChannel"("channelId");

-- CreateIndex
CREATE INDEX "TempVoiceJoinChannel_systemId_idx" ON "TempVoiceJoinChannel"("systemId");

-- CreateIndex
CREATE UNIQUE INDEX "TempVoiceTemplate_systemId_type_key" ON "TempVoiceTemplate"("systemId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "TempVoiceChannel_channelId_key" ON "TempVoiceChannel"("channelId");

-- CreateIndex
CREATE INDEX "TempVoiceChannel_systemId_idx" ON "TempVoiceChannel"("systemId");

-- AddForeignKey
ALTER TABLE "TempVoiceSystem" ADD CONSTRAINT "TempVoiceSystem_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildConfig"("guildId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TempVoiceJoinChannel" ADD CONSTRAINT "TempVoiceJoinChannel_systemId_fkey" FOREIGN KEY ("systemId") REFERENCES "TempVoiceSystem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TempVoiceTemplate" ADD CONSTRAINT "TempVoiceTemplate_systemId_fkey" FOREIGN KEY ("systemId") REFERENCES "TempVoiceSystem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TempVoiceChannel" ADD CONSTRAINT "TempVoiceChannel_systemId_fkey" FOREIGN KEY ("systemId") REFERENCES "TempVoiceSystem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

