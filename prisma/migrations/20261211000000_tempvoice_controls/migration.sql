-- DropIndex
DROP INDEX "TempVoiceSystem_name_key";

-- AlterTable
ALTER TABLE "TempVoiceTemplate" ADD COLUMN     "privacy" TEXT NOT NULL DEFAULT 'OPEN';

-- AlterTable
ALTER TABLE "TempVoiceChannel" ADD COLUMN     "panelMessageId" TEXT,
ADD COLUMN     "privacy" TEXT NOT NULL DEFAULT 'OPEN';

-- CreateTable
CREATE TABLE "TempVoiceAccess" (
    "channelId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,

    CONSTRAINT "TempVoiceAccess_pkey" PRIMARY KEY ("channelId","userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "TempVoiceSystem_guildId_name_key" ON "TempVoiceSystem"("guildId", "name");

-- AddForeignKey
ALTER TABLE "TempVoiceAccess" ADD CONSTRAINT "TempVoiceAccess_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "TempVoiceChannel"("channelId") ON DELETE CASCADE ON UPDATE CASCADE;

