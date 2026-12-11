-- CreateTable
CREATE TABLE "CinemaSuggestion" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "year" TEXT NOT NULL,
    "overview" TEXT NOT NULL,
    "runtime" INTEGER,
    "posterUrl" TEXT,
    "trailerUrl" TEXT,
    "note" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "CinemaSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CinemaSuggestion_guildId_status_createdAt_idx" ON "CinemaSuggestion"("guildId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CinemaSuggestion_guildId_userId_idx" ON "CinemaSuggestion"("guildId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "CinemaSuggestion_guildId_tmdbId_key" ON "CinemaSuggestion"("guildId", "tmdbId");

