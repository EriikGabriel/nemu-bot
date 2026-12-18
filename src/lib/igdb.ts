import { setTimeout } from "node:timers/promises"
import { createKeyedQueue } from "./keyedQueue.js"
import { localDay } from "./saoPauloCalendar.js"
import { z } from "zod"

const keywords = z.array(z.object({ slug: z.string() })).default([])
export const femaleProtagonistCategory = "https://www.igdb.com/categories/female-protagonist"

const responseSchema = z.array(z.object({
  id: z.number().int(),
  slug: z.string(),
  name: z.string(),
  url: z.url().optional(),
  genres: z.array(z.number().int()).default([]),
  version_parent: z.union([z.number().int(), z.object({ id: z.number().int(), keywords })]).optional(),
  keywords,
  alternative_names: z.array(z.object({ name: z.string() })).default([]),
}).transform(({ version_parent, keywords, ...game }) => ({
  ...game,
  version_parent: typeof version_parent === "object" ? version_parent.id : version_parent,
  femaleProtagonist: [...keywords, ...(typeof version_parent === "object" ? version_parent.keywords : [])]
    .some(({ slug }) => slug === "female-protagonist"),
})))
const tokenSchema = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() })
export type Game = z.infer<typeof responseSchema>[number]

const fields = "id,name,slug,url,genres,keywords.slug,version_parent.id,version_parent.keywords.slug,alternative_names.name"
const queue = createKeyedQueue()
const lookups = createKeyedQueue()
const cache = new Map<string, { game: Game | null; expiresAt: number }>()
const pendingNames = new Map<string, Promise<Game | null>>()
let token: { value: string; expiresAt: number } | undefined
let nextRequest = 0
let dailyTopGames: { day: number; names: readonly string[] } | undefined

export function igdbConfigured() {
  return Boolean(process.env.IGDB_CLIENT_ID?.trim() && process.env.IGDB_CLIENT_SECRET?.trim())
}

export function normalizeGameName(name: string) {
  return name.replace(/[™®©]/gu, "").normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim()
}

async function igdbToken() {
  if (token && token.expiresAt > Date.now()) return token.value
  const clientId = process.env.IGDB_CLIENT_ID?.trim()
  const clientSecret = process.env.IGDB_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) throw new Error("Configure IGDB_CLIENT_ID e IGDB_CLIENT_SECRET para consultar o catálogo.")
  const response = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`A Twitch recusou o acesso ao IGDB (HTTP ${response.status}).`)
  const data = tokenSchema.parse(await response.json())
  token = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 - 60_000 }
  return token.value
}

function queryIgdb(endpoint: "games" | "popularity_primitives", body: string): Promise<unknown> {
  return queue("igdb", async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const accessToken = await igdbToken()
      await setTimeout(Math.max(0, nextRequest - Date.now()))
      nextRequest = Date.now() + 275
      const response = await fetch(`https://api.igdb.com/v4/${endpoint}`, {
        method: "POST",
        headers: { "Client-ID": process.env.IGDB_CLIENT_ID!.trim(), Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
        body,
        signal: AbortSignal.timeout(8000),
      })
      if (response.status === 401 && attempt === 0) {
        token = undefined
        continue
      }
      if (!response.ok) throw new Error(`IGDB indisponível (HTTP ${response.status}).`)
      return response.json()
    }
    throw new Error("O IGDB recusou a autenticação.")
  })
}

async function queryGames(body: string) {
  return responseSchema.parse(await queryIgdb("games", body))
}

const popularitySchema = z.array(z.object({ game_id: z.number().int().positive() }))
const popularNameSchema = z.array(z.object({ id: z.number().int().positive(), name: z.string().trim().min(1) }))

export function popularGameNames(now = new Date()) {
  if (!igdbConfigured()) return Promise.resolve([])
  const day = localDay(now).getTime()
  return lookups("popscore", async () => {
    if (dailyTopGames?.day === day) return dailyTopGames.names
    // IGDB Visits is the daily PopScore signal for visits to game pages.
    const ranking = popularitySchema.parse(await queryIgdb("popularity_primitives",
      "fields game_id; where popularity_type = 1; sort value desc; limit 10;"))
    const ids = [...new Set(ranking.slice(0, 10).map(({ game_id }) => game_id))]
    if (!ids.length) return []
    const games = popularNameSchema.parse(await queryIgdb("games",
      `fields id,name; where id = (${ids.join(",")}); limit 10;`))
    const namesById = new Map(games.map(({ id, name }) => [id, name]))
    const names = [...new Set(ids.flatMap((id) => namesById.get(id) ?? []))]
    if (names.length) dailyTopGames = { day, names }
    return names
  })
}

export function canonicalGameId(game: Game) {
  return game.version_parent ?? game.id
}

function remember(key: string, game: Game | null) {
  cache.delete(key)
  cache.set(key, { game, expiresAt: Date.now() + (game ? 7 * 86_400_000 : 30 * 60_000) })
  if (cache.size > 1024) cache.delete(cache.keys().next().value!)
  return game
}

export function matchGame(name: string, candidates: Game[]) {
  const key = normalizeGameName(name)
  if (!key) return null
  const matches = candidates.filter((candidate) =>
    [candidate.name, ...candidate.alternative_names.map(({ name }) => name)].some((title) =>
      normalizeGameName(title) === key,
    ),
  )
  if (new Set(matches.map(canonicalGameId)).size !== 1) return null
  const selected = matches.find(({ version_parent }) => !version_parent) ?? matches[0]
  return {
    ...selected,
    genres: [...new Set(matches.flatMap(({ genres }) => genres))],
    femaleProtagonist: matches.some(({ femaleProtagonist }) => femaleProtagonist),
  }
}

export function catalogGame(slug: string) {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error("Identificador de jogo inválido.")
  const key = `slug:${slug}`
  return lookups(key, async () => {
    const existing = cache.get(key)
    if (existing && existing.expiresAt > Date.now()) return existing.game
    const candidates = await queryGames(`fields ${fields}; where slug = ${JSON.stringify(slug)}; limit 2;`)
    return remember(key, candidates.length === 1 ? candidates[0] : null)
  })
}

export async function resolvePlayingGame(name: string) {
  const normalized = normalizeGameName(name)
  if (!normalized || name.length > 160) return null
  const key = `name:${normalized}`
  const existing = cache.get(key)
  if (existing && existing.expiresAt > Date.now()) return existing.game
  const pending = pendingNames.get(key)
  if (pending) return pending
  if (pendingNames.size >= 16) return null

  const request = queryGames(`search ${JSON.stringify(name)}; fields ${fields}; limit 50;`)
    .then((results) => remember(key, matchGame(name, results)))
  pendingNames.set(key, request)
  try {
    return await request
  } finally {
    pendingNames.delete(key)
  }
}
