import { test } from "node:test"
import assert from "node:assert/strict"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
const { votingResult, parseCinemaSession } = await import("../build/discord/features/cinema/cinemaRules.js")
const { castCinemaVote, finishCinemaPoll } = await import("../build/discord/features/cinema/polls.js")
const { prisma } = await import("../build/database/index.js")
const { searchMovies, movieDetails } = await import("../build/discord/features/cinema/tmdb.js")
test("apuração resolve vencedor, empate e ausência de votos sem sortear", () => {
  assert.equal(votingResult(["a", "b"], []).status, "NO_VOTES")
  assert.equal(votingResult(["a", "b"], [{ optionId: "a" }, { optionId: "b" }]).status, "TIE")
  const result = votingResult(["a", "b"], [{ optionId: "a" }, { optionId: "a" }, { optionId: "b" }])
  assert.equal(result.status, "CLOSED")
  assert.equal(result.winnerId, "a")
  assert.equal(result.counts.get("a"), 2)
})
test("horário de sessão usa São Paulo e rejeita datas inexistentes", () => {
  assert.equal(parseCinemaSession("2026-12-20 20:30").toISOString(), "2026-12-20T23:30:00.000Z")
  for (const input of ["2026-02-30 20:00", "2026-12-01 24:00", "20/12/2026 20h", "2026-13-01 10:00"])
    assert.throws(() => parseCinemaSession(input))
})
test("um voto por membro, troca, encerramento e autorização por servidor", async () => {
  let poll = {
    id: "poll",
    guildId: "guild",
    status: "OPEN",
    endsAt: new Date(Date.now() + 60000),
    options: [
      { id: "a", tmdbId: 1 },
      { id: "b", tmdbId: 2 },
    ],
    votes: [],
  }
  const votes = new Map()
  const resets = []
  prisma.cinemaMovie.deleteMany = async ({ where }) => resets.push(where.guildId)
  prisma.$transaction = async (fn) => fn(prisma)
  prisma.$queryRaw = async () => []
  prisma.cinemaPoll.findUnique = async () => poll
  prisma.cinemaPoll.findUniqueOrThrow = async () => ({ ...poll, votes: [...votes.values()] })
  prisma.cinemaPoll.update = async ({ data }) => Object.assign(poll, data)
  const ticketUpdates = []
  prisma.nemuShopOrder.updateMany = async ({ where, data }) => {
    assert.equal(where.pollId, "poll")
    ticketUpdates.push(data)
  }
  prisma.cinemaVote.upsert = async ({ create }) => votes.set(create.userId, { optionId: create.optionId })
  await castCinemaVote("guild", "poll", "user", "a")
  await castCinemaVote("guild", "poll", "user", "b")
  assert.equal(votes.size, 1)
  assert.equal(votes.get("user").optionId, "b")
  await assert.rejects(castCinemaVote("other", "poll", "user", "a"))
  await assert.rejects(castCinemaVote("guild", "poll", "user", "not-an-option"))
  poll.endsAt = new Date(Date.now() - 1)
  await assert.rejects(castCinemaVote("guild", "poll", "late", "a"))
  await finishCinemaPoll("guild", "poll")
  assert.equal(poll.winnerId, "b")
  assert.equal(poll.status, "CLOSED")
  assert.ok(poll.needsPublish)
  await assert.rejects(castCinemaVote("guild", "poll", "user", "a"))
  poll = { ...poll, status: "TIE", winnerId: null, options: [...poll.options, { id: "c", tmdbId: 3 }] }
  votes.set("second", { optionId: "a" })
  await assert.rejects(finishCinemaPoll("guild", "poll", 3))
  await finishCinemaPoll("guild", "poll", 1)
  assert.equal(poll.winnerId, "a")
  votes.clear()
  poll.status = "NO_VOTES"
  poll.winnerId = null
  await finishCinemaPoll("guild", "poll", 3)
  assert.equal(poll.winnerId, "c")
  await finishCinemaPoll("guild", "poll")
  poll.status = "OPEN"
  poll.winnerId = null
  await finishCinemaPoll("guild", "poll", undefined, true)
  assert.ok(ticketUpdates[0].fulfilledAt instanceof Date)
  assert.deepEqual(ticketUpdates.at(-1), { pollId: null })
  assert.deepEqual(resets, ["guild", "guild", "guild"])
})
test("TMDB exige token, pede pt-BR e produz cartaz/trailer sem baixar imagens", async () => {
  const original = globalThis.fetch,
    token = process.env.TMDB_READ_ACCESS_TOKEN
  delete process.env.TMDB_READ_ACCESS_TOKEN
  await assert.rejects(searchMovies("filme"), /TMDB_READ_ACCESS_TOKEN/)
  process.env.TMDB_READ_ACCESS_TOKEN = "test-token"
  globalThis.fetch = async (url, options) => {
    assert.equal(url.searchParams.get("language"), "pt-BR")
    assert.equal(options.headers.Authorization, "Bearer test-token")
    return {
      ok: true,
      json: async () =>
        url.pathname.includes("/search/")
          ? { results: [{ id: 1, title: "Filme", release_date: "2026-01-01" }] }
          : {
              id: 1,
              title: "Filme",
              overview: "Sinopse",
              release_date: "2026-01-01",
              runtime: 90,
              poster_path: "/poster.jpg",
              videos: { results: [{ site: "YouTube", type: "Trailer", key: "test" }] },
            },
    }
  }

  try {
    assert.equal((await searchMovies("Filme"))[0].id, 1)
    const details = await movieDetails(1)
    assert.equal(details.runtime, 90)
    assert.equal(details.posterUrl, "https://image.tmdb.org/t/p/w500/poster.jpg")
    assert.ok(details.trailerUrl.includes("youtube.com"))
    globalThis.fetch = async () => ({ ok: false, status: 401 })
    await assert.rejects(movieDetails(1), /rejeitado/)
    globalThis.fetch = async () => ({ ok: false, status: 429 })
    await assert.rejects(movieDetails(1), /Limite/)
  } finally {
    globalThis.fetch = original
    if (token === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN
    else process.env.TMDB_READ_ACCESS_TOKEN = token
  }
})

test("recupera prazo vencido após reinício e edita/fixa a mesma mensagem sem duplicar", async () => {
  const { recoverCinemaPolls, publishCinemaPoll } = await import("../build/discord/features/cinema/publication.js")
  const movie = {
    id: "a",
    tmdbId: 1,
    title: "Filme",
    year: "2026",
    overview: "Sinopse",
    runtime: 90,
    posterUrl: null,
    trailerUrl: null,
  }
  const poll = {
    id: "poll",
    guildId: "guild",
    channelId: "channel",
    voiceChannelId: null,
    endsAt: new Date(Date.now() - 10000),
    sessionAt: new Date(Date.now() + 60000),
    status: "OPEN",
    winnerId: null,
    messageId: "message",
    needsPublish: false,
    options: [movie, { ...movie, id: "b", tmdbId: 2 }],
    votes: [{ optionId: "a" }],
  }
  let sends = 0,
    pins = 0,
    edits = 0
  const message = {
    id: "message",
    pinned: false,
    edit: async (payload) => {
      edits++
      assert.equal(payload.components.length, 1)
      assert.equal(payload.components[0].components[0].data.custom_id, "cinema/suggest")
      assert.match(payload.content, /EM CARTAZ/)
    },
    pin: async () => {
      pins++
      message.pinned = true
    },
  }
  const channel = {
    isTextBased: () => true,
    isSendable: () => true,
    isThread: () => false,
    permissionsFor: () => ({ has: () => true }),
    messages: { fetch: async () => message },
    send: async () => {
      sends++
      return message
    },
  }
  const guild = {
    id: "guild",
    channels: { fetch: async () => channel },
    members: { fetchMe: async () => ({}) },
  }
  prisma.$transaction = async (fn) => fn(prisma)
  prisma.$queryRaw = async () => []
  prisma.cinemaPoll.findMany = async () => [poll]
  prisma.cinemaPoll.findUniqueOrThrow = async () => poll
  prisma.cinemaPoll.update = async ({ data }) => Object.assign(poll, data)
  prisma.cinemaSettings.findUnique = async () => ({ posterMessageId: null })
  prisma.cinemaSettings.update = async () => ({})
  await recoverCinemaPolls({ guilds: { cache: new Map([["guild", guild]]) } })
  assert.equal(poll.status, "CLOSED")
  assert.equal(poll.winnerId, "a")
  assert.equal(poll.needsPublish, false)
  assert.equal(sends, 0)
  assert.equal(pins, 1)
  assert.equal(edits, 1)
  await publishCinemaPoll(guild, "poll")
  assert.equal(pins, 1)
  assert.equal(sends, 0)
})
