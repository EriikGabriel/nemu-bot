import { type SidequestSettings } from "@database/prisma/client.js"
import { localDay, localMidnight } from "@lib/saoPauloCalendar.js"
import { canUseDecorativeRole } from "@shared/decorativeRole.js"
import { type Guild, RESTJSONErrorCodes, type Role } from "discord.js"
import { prisma } from "#database"

export const awardPlaces = {
  mensal: "monthlyRoleId",
  anual1: "annualFirstRoleId",
  anual2: "annualSecondRoleId",
  anual3: "annualThirdRoleId",
} as const

type AwardPlace = keyof typeof awardPlaces
type Period = "month" | "year"

export function rankingWindow(period: Period, now: Date) {
  const day = localDay(now)
  const year = day.getUTCFullYear()
  const month = period === "month" ? day.getUTCMonth() : 0
  const start = new Date(Date.UTC(year, month, 1))
  const end = new Date(Date.UTC(period === "year" ? year + 1 : year, period === "month" ? month + 1 : 0, 1))
  return { start: localMidnight(start), end: localMidnight(end) }
}

export function closedWindow(period: Period, now: Date) {
  const { start: current } = rankingWindow(period, now)
  return rankingWindow(period, new Date(current.getTime() - 1))
}

export function awardOrder(entries: { userId: string; points: number; missions: number; last: Date | null }[]) {
  return entries.toSorted((a, b) => b.points - a.points || b.missions - a.missions
    || (a.last?.getTime() ?? Infinity) - (b.last?.getTime() ?? Infinity) || a.userId.localeCompare(b.userId))
}

async function closedWinners(guildId: string, period: Period, now: Date) {
  const { start, end } = closedWindow(period, now)
  const key = `${period}:${start.toISOString().slice(0, 10)}`
  const where = { guildId_period: { guildId, period: key } }
  const existing = await prisma.sidequestAward.findUnique({ where })
  if (existing) return existing
  const rows = await prisma.sidequestProgress.groupBy({
    by: ["userId"],
    where: { board: { guildId }, completedAt: { gte: start, lt: end }, points: { gt: 0 } },
    _sum: { points: true },
    _count: { slot: true },
    _max: { completedAt: true },
  })
  const winners = awardOrder(rows.map(({ userId, _sum, _count, _max }) => ({
    userId, points: _sum.points ?? 0, missions: _count.slot, last: _max.completedAt,
  }))).slice(0, period === "month" ? 1 : 3).map(({ userId }) => userId)
  const award = await prisma.sidequestAward.upsert({ where, create: { guildId, period: key, winners }, update: {} })
  return award
}

export async function latestClosedSidequestChampionship(guildId: string, now = new Date()) {
  if (now.getTime() - rankingWindow("year", now).start.getTime() < 5 * 60_000) return null
  if (!(await prisma.sidequestSettings.findUnique({ where: { guildId }, select: { guildId: true } }))) return null
  return closedWinners(guildId, "year", now)
}

async function memberForAward(guild: Guild, userId: string) {
  return guild.members.fetch({ user: userId, force: true }).catch((error: unknown) => {
    if ((error as { code?: number }).code === RESTJSONErrorCodes.UnknownMember) return null
    throw error
  })
}

async function removeOldGrant(guild: Guild, place: AwardPlace, roleId?: string | null, userId?: string) {
  const id = { guildId: guild.id, place }
  const where = { guildId_place: id }
  const previous = await prisma.sidequestRoleGrant.findUnique({ where })
  if (previous && (previous.roleId !== roleId || previous.userId !== userId)) {
    const member = await memberForAward(guild, previous.userId)
    if (member?.roles.cache.has(previous.roleId)) {
      await member.roles.remove(previous.roleId, "Encerramento da premiação de sidequests").catch((error: unknown) => {
        if ((error as { code?: number }).code !== RESTJSONErrorCodes.UnknownRole) throw error
      })
    }
    await prisma.sidequestRoleGrant.deleteMany({ where: { ...id, roleId: previous.roleId, userId: previous.userId } })
    return null
  }
  return previous
}

async function grantRole(guild: Guild, place: AwardPlace, role: Role, userId: string, alreadyGranted: boolean) {
  const roleId = role.id
  const member = await memberForAward(guild, userId)
  if (!member || member.roles.cache.has(roleId)) return
  if (!alreadyGranted) {
    const id = { guildId: guild.id, place }
    await prisma.sidequestRoleGrant.upsert({
      where: { guildId_place: id },
      create: { ...id, roleId, userId },
      update: { roleId, userId },
    })
  }
  await member.roles.add(roleId, "Premiação de sidequests")
}

export async function syncSidequestAwards(guild: Guild, settings: SidequestSettings, now = new Date()) {
  // Allow the observations queued just before midnight to finish before freezing the final standings.
  if (now.getTime() - rankingWindow("month", now).start.getTime() < 5 * 60_000) return
  const monthly = settings.monthlyRoleId ? (await closedWinners(guild.id, "month", now)).winners : []
  const annual = settings.annualFirstRoleId || settings.annualSecondRoleId || settings.annualThirdRoleId
    ? (await closedWinners(guild.id, "year", now)).winners : []

  const targets = [
    ["mensal", monthly[0]], ["anual1", annual[0]], ["anual2", annual[1]], ["anual3", annual[2]],
  ] as const
  const additions: { place: AwardPlace; role: Role; userId: string; alreadyGranted: boolean }[] = []
  const blocked = new Set<string>()
  for (const [place, userId] of targets) {
    const roleId = settings[awardPlaces[place]]
    try {
      const role = roleId && userId ? await guild.roles.fetch(roleId).catch((error: unknown) => {
        if ((error as { code?: number }).code === RESTJSONErrorCodes.UnknownRole) return null
        throw error
      }) : null
      const eligible = role && canUseDecorativeRole(role) ? role : null
      const previous = await removeOldGrant(guild, place, eligible?.id, userId)
      if (eligible && userId) additions.push({ place, role: eligible, userId, alreadyGranted: Boolean(previous) })
    } catch (error) {
      const previous = await prisma.sidequestRoleGrant.findUnique({ where: { guildId_place: { guildId: guild.id, place } } })
      if (previous) blocked.add(previous.roleId)
      console.error("[Sidequest] Falha ao retirar cargo", guild.id, place, error)
    }
  }
  for (const { place, role, userId, alreadyGranted } of additions) {
    if (!blocked.has(role.id)) {
      await grantRole(guild, place, role, userId, alreadyGranted)
        .catch((error) => console.error("[Sidequest] Falha ao entregar cargo", guild.id, place, error))
    }
  }
}
