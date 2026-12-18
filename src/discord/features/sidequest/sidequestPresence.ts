import { createKeyedQueue } from "@lib/keyedQueue.js"
import { weekWindow } from "@lib/saoPauloCalendar.js"
import { ActivityType, type Client, type Guild, type Presence } from "discord.js"
import cron from "node-cron"
import { prisma } from "#database"
import { canonicalGameId, igdbConfigured, normalizeGameName, resolvePlayingGame } from "@lib/igdb.js"
import { missionsSchema, type Mission } from "./missions.js"
import { advanceTally, isComplete, type Observation, tallySchema } from "./tracking.js"

const tracked = new Set<string>()
const samples = new Map<string, Observation>()
const serialize = createKeyedQueue()
let lastCatalogWarning = 0

type PlayingName = string | null | undefined

export function playingName(presence: Presence | null | undefined): PlayingName {
  if (!presence || presence.status === "offline" || presence.status === "invisible") return undefined
  const names = new Set(presence.activities
    .filter(({ type }) => type === ActivityType.Playing)
    .map(({ name }) => name.trim()).filter(Boolean))
  if (names.size > 1) return undefined
  return names.values().next().value ?? null
}

async function observeGame(name: PlayingName, missions: Mission[]): Promise<Observation["game"]> {
  if (name === null || name === undefined) return name
  const normalized = normalizeGameName(name)
  const exact = missions.flatMap(({ games }) => games ?? [])
    .filter(({ title }) => normalized === normalizeGameName(title))
  const knownGame = exact.length && new Set(exact.map(({ id }) => id)).size === 1 ? exact[0] : undefined
  if (knownGame && (knownGame.femaleProtagonist !== undefined || !missions.some(({ requiresFemaleProtagonist }) => requiresFemaleProtagonist))) {
    return knownGame
  }
  try {
    const game = await resolvePlayingGame(name)
    if (!game) return knownGame
    const id = canonicalGameId(game)
    if (knownGame && knownGame.id !== id) return knownGame
    return { id, genres: game.genres, femaleProtagonist: game.femaleProtagonist }
  } catch (error) {
    const now = Date.now()
    if (now - lastCatalogWarning >= 60_000) {
      lastCatalogWarning = now
      console.warn("[Sidequest] Não foi possível consultar o catálogo do IGDB.", error)
    }
    return knownGame
  }
}

function observe(guildId: string, userId: string, name: PlayingName, at: number) {
  const key = `${guildId}:${userId}`
  return serialize(key, async () => {
    const previous = samples.get(key)
    if (previous && at <= previous.at) return
    const observedAt = new Date(at)
    const rows = await prisma.sidequestProgress.findMany({
      where: {
        userId, completedAt: null, acceptedAt: { lte: observedAt },
        board: { guildId, week: weekWindow(observedAt).period, closesAt: { gt: observedAt } },
      },
      select: { boardId: true, slot: true, acceptedAt: true, tally: true, board: { select: { missions: true, revision: true } } },
    })
    if (!rows.length) {
      samples.delete(key)
      return
    }
    const missions = missionsSchema.parse(rows[0].board.missions)
    const next = { at, game: await observeGame(name, missions.filter((mission) => mission !== null)) }
    const updates = rows.flatMap((row) => {
      const mission = missions[row.slot]
      if (!mission) return []
      const current = tallySchema.parse(row.tally)
      const tally = advanceTally(current, mission, row.acceptedAt.getTime(), previous, next)
      if (tally === current) return []
      return prisma.sidequestProgress.updateMany({
        where: {
          boardId: row.boardId, userId, slot: row.slot, completedAt: null, acceptedAt: row.acceptedAt,
          tally: { equals: current }, board: { revision: row.board.revision },
        },
        data: { tally, ...(isComplete(tally, mission) ? { completedAt: observedAt, points: mission.points } : {}) },
      })
    })
    if (updates.length) await prisma.$transaction(updates)
    samples.set(key, next)
  })
}

function sample(guild: Guild, userId: string) {
  const presence = guild.presences.cache.get(userId)
  return observe(guild.id, userId, playingName(presence), Date.now())
}

function logTrackingError(error: unknown) {
  console.error("[Sidequest] Falha ao acompanhar progresso.", error)
}

export function trackParticipant(guild: Guild, userId: string) {
  tracked.add(`${guild.id}:${userId}`)
  void sample(guild, userId).catch(logTrackingError)
}

export async function presenceChanged(before: Presence | null, after: Presence) {
  const userId = after.userId
  const guild = after.guild
  if (!igdbConfigured() || !guild || !userId || !tracked.has(`${guild.id}:${userId}`)) return
  const name = playingName(after)
  if (name !== playingName(before)) {
    await observe(guild.id, userId, name, Date.now()).catch(logTrackingError)
  }
}

export function startSidequestTracking(client: Client<true>) {
  if (!igdbConfigured()) return
  const run = async () => {
    const previouslyTracked = [...tracked]
    const active = await prisma.sidequestProgress.findMany({
      where: { completedAt: null, board: { closesAt: { gt: new Date() } } },
      distinct: ["boardId", "userId"],
      select: { userId: true, board: { select: { guildId: true } } },
    })
    const members = new Map<string, { guild: Guild; userId: string }>()
    for (const { userId, board } of active) {
      const guild = client.guilds.cache.get(board.guildId)
      if (guild?.available) members.set(`${guild.id}:${userId}`, { guild, userId })
    }
    for (const key of previouslyTracked) {
      if (!members.has(key)) {
        tracked.delete(key)
        samples.delete(key)
      }
    }
    for (const key of members.keys()) tracked.add(key)
    const participants = [...members.values()]
    for (let index = 0; index < participants.length; index += 12) {
      await Promise.all(participants.slice(index, index + 12)
        .map(({ guild, userId }) => sample(guild, userId).catch(logTrackingError)))
    }
  }
  const tick = () => run().catch(logTrackingError)
  cron.schedule("* * * * *", tick, { noOverlap: true })
  void tick()
}
