-- CreateTable
CREATE TABLE "CinemaSettings" (
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "voiceChannelId" TEXT,
    "posterMessageId" TEXT,

    CONSTRAINT "CinemaSettings_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "CinemaMovie" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "year" TEXT NOT NULL,
    "overview" TEXT NOT NULL,
    "runtime" INTEGER,
    "posterUrl" TEXT,
    "trailerUrl" TEXT,

    CONSTRAINT "CinemaMovie_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CinemaPoll" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "voiceChannelId" TEXT,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "sessionAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "winnerId" TEXT,
    "messageId" TEXT,
    "needsPublish" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CinemaPoll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CinemaOption" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "tmdbId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "year" TEXT NOT NULL,
    "overview" TEXT NOT NULL,
    "runtime" INTEGER,
    "posterUrl" TEXT,
    "trailerUrl" TEXT,

    CONSTRAINT "CinemaOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CinemaVote" (
    "pollId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,

    CONSTRAINT "CinemaVote_pkey" PRIMARY KEY ("pollId","userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "CinemaMovie_guildId_tmdbId_key" ON "CinemaMovie"("guildId", "tmdbId");

-- CreateIndex
CREATE INDEX "CinemaPoll_guildId_createdAt_idx" ON "CinemaPoll"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "CinemaPoll_status_endsAt_idx" ON "CinemaPoll"("status", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "CinemaOption_pollId_tmdbId_key" ON "CinemaOption"("pollId", "tmdbId");

-- AddForeignKey
ALTER TABLE "CinemaOption" ADD CONSTRAINT "CinemaOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "CinemaPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CinemaVote" ADD CONSTRAINT "CinemaVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "CinemaPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CinemaVote" ADD CONSTRAINT "CinemaVote_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "CinemaOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;

