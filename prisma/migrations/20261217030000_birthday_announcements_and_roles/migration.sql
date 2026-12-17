ALTER TABLE "GuildConfig" ADD COLUMN "birthdayMessage" TEXT;

CREATE TABLE "BirthdayRoleGrant" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    CONSTRAINT "BirthdayRoleGrant_pkey" PRIMARY KEY ("guildId", "userId", "roleId"),
    CONSTRAINT "BirthdayRoleGrant_guildId_fkey" FOREIGN KEY ("guildId") REFERENCES "GuildConfig"("guildId") ON DELETE CASCADE ON UPDATE CASCADE
);
