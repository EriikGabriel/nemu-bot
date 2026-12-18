import { popularGameNames } from "@lib/igdb.js"
import { saoPaulo } from "@lib/saoPauloCalendar.js"
import { ActivityType, type Client, Events, type PresenceData } from "discord.js"

const minute = 60_000
const clock = new Intl.DateTimeFormat("pt-BR", {
  timeZone: saoPaulo, hourCycle: "h23", hour: "2-digit", minute: "2-digit",
})
const duration = {
  sleeping: [90, 180],
  playing: [45, 105],
  coding: [25, 60],
  available: [25, 75],
} as const

type Habit = keyof typeof duration

const routine = [
  { until: 6 * 60, weights: { sleeping: 65, playing: 24, coding: 0, available: 11 } },
  { until: 14 * 60, weights: { sleeping: 83, playing: 6, coding: 0, available: 11 } },
  { until: 19 * 60, weights: { sleeping: 36, playing: 42, coding: 0, available: 22 } },
  { until: 24 * 60, weights: { sleeping: 26, playing: 56, coding: 6, available: 12 } },
] as const

const projects = [
  "meu caderno de sidequests",
  "um contador de estrelinhas",
  "meu diário de jogos",
  "um botão novo pra lojinha",
] as const

export function planNemuSession(now: Date, random = Math.random) {
  const parts = clock.formatToParts(now)
  const hour = Number(parts.find(({ type }) => type === "hour")?.value)
  const minutes = Number(parts.find(({ type }) => type === "minute")?.value)
  const minuteOfDay = hour * 60 + minutes
  const block = routine.find(({ until }) => minuteOfDay < until)!
  const { sleeping, playing, coding, available } = block.weights
  const roll = random() * (sleeping + playing + coding + available)
  const habit: Habit = roll < sleeping ? "sleeping"
    : roll < sleeping + playing ? "playing"
      : roll < sleeping + playing + coding ? "coding" : "available"
  const [min, max] = duration[habit]
  const sessionMs = (min + Math.floor(random() * (max - min + 1))) * minute
  const boundary = (block.until - minuteOfDay) * minute - now.getTime() % minute
  return { habit, until: now.getTime() + Math.min(sessionMs, boundary) }
}

export function nemuPresence(habit: Habit, games: readonly string[] = [], lastGame?: string, random = Math.random): PresenceData {
  if (habit === "sleeping") return { status: "idle", afk: true, activities: [] }
  if (habit === "coding") {
    const project = projects[Math.floor(random() * projects.length)]
    return { status: "dnd", activities: [{ type: ActivityType.Custom, name: "Custom Status", state: `💻 Codando ${project} no VS Code` }] }
  }
  if (habit === "playing" && games.length) {
    const choices = games.length > 1 ? games.filter((game) => game !== lastGame) : games
    return { status: "dnd", activities: [{ type: ActivityType.Playing, name: choices[Math.floor(random() * choices.length)] }] }
  }
  return { status: "online", activities: [] }
}

export function startNemuPresence(client: Client<true>) {
  let lastPresence: PresenceData | undefined
  let lastGame: string | undefined
  client.on(Events.ShardReady, (shardId) => {
    if (lastPresence) client.user.setPresence({ ...lastPresence, shardId })
  })

  async function tick() {
    let nextAt = Date.now() + 20 * minute
    try {
      const session = planNemuSession(new Date())
      const games = session.habit === "playing"
        ? await popularGameNames().catch((error: unknown) => {
          console.warn("[Nemu] Não consegui buscar os jogos populares no IGDB.", error)
          return []
        })
        : []
      nextAt = session.habit === "playing" && !games.length
        ? Math.min(session.until, nextAt)
        : session.until
      if (session.until <= Date.now()) return

      const presence = nemuPresence(session.habit, games, lastGame)
      if (JSON.stringify(presence) !== JSON.stringify(lastPresence)) {
        client.user.setPresence(presence)
        lastPresence = presence
      }
      const activity = presence.activities?.[0]
      if (activity?.type === ActivityType.Playing) lastGame = activity.name
    } catch (error) {
      console.warn("[Nemu] Não consegui atualizar a presença.", error)
      nextAt = Date.now() + 20 * minute
    } finally {
      setTimeout(() => { void tick() }, Math.max(1, nextAt - Date.now())).unref()
    }
  }

  void tick()
}
