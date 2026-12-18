import { localMidnight, weekWindow } from "@lib/saoPauloCalendar.js"
import { prisma } from "#database"
import { draftSchema, draftWeek, type Draft } from "./missions.js"

export class SidequestError extends Error {}

const day = 86_400_000
export const weeksPerPage = 4

export function missionDate(input: string) {
  const date = input.replace(/^(\d{2})([ /])(\d{2})\2(\d{4})$/, "$4-$3-$1")
  const parsed = new Date(`${date}T00:00:00Z`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== date || parsed.getUTCFullYear() < 2000 || parsed.getUTCFullYear() > 2099) {
    throw new SidequestError("Use uma data válida entre 2000 e 2099 no formato DD/MM/AAAA, como 08/03/2027.")
  }
  return { ...weekWindow(localMidnight(parsed)), date }
}

export async function missionOverrides(guildId: string, weeks: string[]) {
  const rows = await prisma.sidequestMissionOverride.findMany({ where: { guildId, week: { in: weeks } } })
  const result = new Map<string, Map<number, Draft | null>>()
  for (const row of rows) {
    const entries = result.get(row.week) ?? new Map<number, Draft | null>()
    entries.set(row.slot, row.mission === null ? null : draftSchema.parse(row.mission))
    result.set(row.week, entries)
  }
  return result
}

export async function sidequestCalendar(guildId: string, range: number | string, requestedPage: number) {
  const year = typeof range === "number" ? range : null
  const first = missionDate(typeof range === "number" ? `${range}-01-01` : range).monday.getTime()
  const length = year === null ? 54 : Math.ceil((Date.UTC(year + 1, 0, 1) - first) / (7 * day))
  const weeks = Array.from({ length }, (_, index) => {
    const monday = new Date(first + index * 7 * day)
    return { monday, week: monday.toISOString().slice(0, 10) }
  })
  const pages = Math.ceil(weeks.length / weeksPerPage)
  const page = Math.min(Math.max(1, requestedPage), pages)
  const slice = weeks.slice((page - 1) * weeksPerPage, page * weeksPerPage)
  const overrides = await missionOverrides(guildId, slice.map(({ week }) => week))
  return { year, range, page, pages, weeks: slice.map(({ monday, week }) => {
    const slots = overrides.get(week)
    return { week, missions: draftWeek(monday).map((original, slot) => ({
      original,
      mission: slots?.has(slot) ? slots.get(slot) ?? null : original,
      changed: Boolean(slots?.has(slot)),
    })) }
  }) }
}

export function missionRules(mission: Draft | null) {
  return mission && JSON.stringify([
    mission.mode, mission.genreId, mission.minutes, mission.points, mission.availableOn, mission.requiresFemaleProtagonist,
    mission.slugs && [...mission.slugs].sort(),
  ])
}
