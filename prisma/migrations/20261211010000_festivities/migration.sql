-- CreateTable
CREATE TABLE "Festivity" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDay" INTEGER NOT NULL,
    "endDay" INTEGER NOT NULL,
    "image" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Festivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FestivitySettings" (
    "guildId" TEXT NOT NULL,
    "defaultImage" TEXT,
    "defaultKey" TEXT,
    "previewImage" TEXT,
    "previewUntil" TIMESTAMP(3),
    "appliedKey" TEXT,
    "appliedIcon" TEXT,

    CONSTRAINT "FestivitySettings_pkey" PRIMARY KEY ("guildId")
);

-- CreateIndex
CREATE INDEX "Festivity_guildId_idx" ON "Festivity"("guildId");

-- CreateIndex
CREATE UNIQUE INDEX "Festivity_guildId_name_key" ON "Festivity"("guildId", "name");

