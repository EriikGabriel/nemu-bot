import { z } from "zod"
import { type Mission } from "./missions.js"

const minute = 60_000
const maximumGap = 90_000
const sessionBreak = 15 * minute

export const tallySchema = z.object({
  time: z.number().int().nonnegative(),
  games: z.record(z.string(), z.number().int().nonnegative()),
  sessions: z.number().int().nonnegative(),
  sessionTime: z.number().int().nonnegative(),
  sessionCounted: z.boolean(),
  sessionGame: z.number().int().positive().nullable(),
  awaySince: z.number().int().nullable(),
  creditedThrough: z.number().int().nonnegative().default(0),
})
export type Tally = z.infer<typeof tallySchema>
export const emptyTally: Tally = {
  time: 0, games: {}, sessions: 0, sessionTime: 0, sessionCounted: false, sessionGame: null, awaySince: null,
  creditedThrough: 0,
}

export type ObservedGame = { id: number; genres: number[]; femaleProtagonist?: boolean }
export type Observation = {
  at: number
  game: ObservedGame | null | undefined // null: no game is visible; undefined: no reliable observation
}

function eligible(game: ObservedGame, mission: Mission, tally: Tally) {
  return (!mission.games || mission.games.some(({ id }) => id === game.id))
    && (!mission.genreId || game.genres.includes(mission.genreId))
    && (!mission.requiresFemaleProtagonist || game.femaleProtagonist === true)
    && (mission.mode !== "sessions" || !tally.sessions || tally.sessionGame === game.id)
}

export function matchesMission(game: ObservedGame, mission: Mission) {
  return eligible(game, mission, emptyTally)
}

export function advanceTally(
  current: Tally,
  mission: Mission,
  acceptedAt: number,
  previous: Observation | undefined,
  next: Observation,
) {
  const sameWindow = previous && previous.at < next.at && next.at - previous.at <= maximumGap
  const game = next.game
  const qualifies = game && eligible(game, mission, current)
  const target = mission.minutes * minute
  const elapsed = sameWindow && qualifies && previous.game?.id === game.id
    ? Math.max(0, next.at - Math.max(previous.at, acceptedAt, current.creditedThrough))
    : 0

  if (mission.mode === "time") {
    return elapsed ? { ...current, creditedThrough: next.at, time: Math.min(target, current.time + elapsed) } : current
  }
  if (mission.mode === "games") {
    if (!elapsed || !game) return current
    return {
      ...current, creditedThrough: next.at,
      games: { ...current.games, [game.id]: Math.min(target, (current.games[game.id] ?? 0) + elapsed) },
    }
  }

  let tally = current
  if (!sameWindow || previous?.game === undefined || game === undefined) {
    // A gap after a restart or an unknown presence cannot prove a break between sessions.
    if (tally.awaySince !== null) tally = { ...tally, awaySince: null }
    return tally
  }
  if (!qualifies) {
    return tally.awaySince === null && tally.sessionTime > 0
      ? { ...tally, awaySince: Math.max(next.at, acceptedAt) }
      : tally
  }
  if (tally.awaySince !== null) {
    tally = next.at - tally.awaySince >= sessionBreak
      ? { ...tally, awaySince: null, sessionTime: 0, sessionCounted: false }
      : { ...tally, awaySince: null }
  }
  if (!elapsed || tally.sessionCounted || !game) return tally

  const sessionTime = Math.min(target, (tally.sessionGame === game.id ? tally.sessionTime : 0) + elapsed)
  const counted = sessionTime === target
  return {
    ...tally,
    sessionTime,
    sessions: tally.sessions + Number(counted),
    sessionCounted: counted,
    sessionGame: game.id,
    creditedThrough: next.at,
  }
}

export function isComplete(tally: Tally, mission: Mission) {
  const target = mission.minutes * minute
  if (mission.mode === "time") return tally.time >= target
  if (mission.mode === "games") return Object.values(tally.games).filter((time) => time >= target).length >= 2
  return tally.sessions >= 2
}
