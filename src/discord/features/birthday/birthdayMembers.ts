import { prisma } from "#database"
import { RESTJSONErrorCodes, type Guild, type GuildMember } from "discord.js"

export async function birthdayMembers(guild: Guild, day: number, month: number, limit = Infinity) {
  const birthdays = await prisma.birthday.findMany({ where: { day, month }, select: { userId: true } })
  const members: GuildMember[] = []

  for (const { userId } of birthdays) {
    try {
      members.push(await guild.members.fetch(userId))
      if (members.length >= limit) break
    } catch (error) {
      if ((error as { code?: number }).code !== RESTJSONErrorCodes.UnknownMember) throw error
    }
  }

  return members
}

export async function birthdayMemberIds(guild: Guild, day: number, month: number, limit = Infinity) {
  return (await birthdayMembers(guild, day, month, limit)).map((member) => member.id)
}
