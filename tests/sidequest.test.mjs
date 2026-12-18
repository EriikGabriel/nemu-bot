import assert from "node:assert/strict"
import { test } from "node:test"
import { ActivityType, ComponentType, MessageFlags } from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"

const { draftWeek } = await import("../build/discord/features/sidequest/missions.js")
const { catalogGame, matchGame, resolvePlayingGame } = await import("../build/discord/features/sidequest/igdb.js")
const { advanceTally, emptyTally, isComplete } = await import("../build/discord/features/sidequest/tracking.js")
const { acceptSidequest, rankingWindow, rankSidequests, sidequestRanking } = await import("../build/discord/features/sidequest/sidequest.js")
const { playingName } = await import("../build/discord/features/sidequest/sidequestPresence.js")
const { boardCard } = await import("../build/discord/features/sidequest/sidequestUI.js")
const { weekWindow } = await import("../build/lib/saoPauloCalendar.js")
const { prisma } = await import("../build/database/index.js")

const minute = 60_000
const observed = (minutes, game) => ({ at: minutes * minute, game })
const firstGame = { id: 1, genres: [31] }
const secondGame = { id: 2, genres: [31] }
const wrongGenre = { id: 3, genres: [8] }
const basicMission = { title: "Título", request: "Pedido", thanks: "Valeu!", points: 10, minutes: 2, mode: "time" }

test("54 semanas têm objetivos distintos e o calendário substitui só a terceira missão", () => {
  const first = Date.UTC(2027, 0, 4)
  const unique = new Set()
  const events = new Set()
  for (let index = 0; index < 54; index++) {
    const date = new Date(first + index * 7 * 24 * 60 * minute)
    const missions = draftWeek(date)
    assert.deepEqual(missions.map(({ points }) => points), [10, 20, 30])
    missions.forEach((mission, slot) => {
      const signature = JSON.stringify([slot, mission.mode, mission.slugs, mission.genreId, mission.minutes, mission.requiresFemaleProtagonist])
      assert.ok(!unique.has(signature), signature)
      unique.add(signature)
      if (mission.event) {
        assert.equal(slot, 2)
        events.add(mission.event)
      }
    })
  }
  assert.equal(unique.size, 162)
  const womensDay = draftWeek(new Date("2027-03-08")).at(-1)
  assert.equal(womensDay.requiresFemaleProtagonist, true)
  assert.equal(womensDay.slugs, undefined)
  assert.equal(womensDay.genreId, undefined)
  assert.equal(draftWeek(new Date("2027-03-22")).at(-1).event, "Páscoa")
  assert.deepEqual([...events].sort(), ["Ano-Novo", "Dia das Mulheres", "Dia do Gamer", "Natal", "Páscoa"])
})

test("a virada semanal e os dois placares usam os limites de São Paulo", async (t) => {
  const before = new Date("2028-01-01T02:59:59.999Z")
  const after = new Date("2028-01-01T03:00:00.000Z")
  assert.equal(weekWindow(new Date("2027-01-04T02:59:59.999Z")).period, "2026-12-28")
  assert.equal(weekWindow(new Date("2027-01-04T03:00:00.000Z")).period, "2027-01-04")
  assert.deepEqual(rankingWindow("year", before), {
    start: new Date("2027-01-01T03:00:00.000Z"), end: after,
  })
  assert.deepEqual(rankingWindow("month", after), {
    start: after, end: new Date("2028-02-01T03:00:00.000Z"),
  })
  assert.deepEqual(rankSidequests([
    { userId: "a", points: 10, missions: 1 }, { userId: "b", points: 20, missions: 2 },
    { userId: "c", points: 20, missions: 1 },
  ]).map(({ userId, position }) => [userId, position]), [["b", 1], ["c", 1], ["a", 3]])
  const original = prisma.sidequestProgress.groupBy
  t.after(() => { prisma.sidequestProgress.groupBy = original })
  prisma.sidequestProgress.groupBy = async ({ where }) => {
    assert.equal(where.board.guildId, "guild")
    assert.deepEqual(where.completedAt.gte, after)
    return []
  }
  assert.deepEqual(await sidequestRanking("guild", "year", after), [])
})

test("o tempo contabiliza somente observações próximas, após o aceite e no gênero elegível", () => {
  const mission = { ...basicMission, genreId: 31 }
  const start = observed(0, firstGame)
  const tick = observed(1, firstGame)
  const acceptedAt = minute / 2
  let tally = advanceTally(emptyTally, mission, acceptedAt, start, tick)
  assert.equal(tally.time, minute / 2)
  assert.equal(advanceTally(tally, mission, acceptedAt, start, tick), tally)
  tally = advanceTally(tally, mission, acceptedAt, observed(2, wrongGenre), observed(3, wrongGenre))
  tally = advanceTally(tally, mission, acceptedAt, observed(3, wrongGenre), observed(4, firstGame))
  tally = advanceTally(tally, mission, acceptedAt, observed(4, firstGame), observed(6, firstGame))
  tally = advanceTally(tally, mission, acceptedAt, observed(6, firstGame), observed(7, undefined))
  tally = advanceTally(tally, mission, acceptedAt, observed(7, undefined), observed(8, secondGame))
  assert.equal(tally.time, minute / 2)
  tally = advanceTally(tally, mission, acceptedAt, observed(8, secondGame), observed(9, secondGame))
  tally = advanceTally(tally, mission, acceptedAt, observed(9, secondGame), observed(10, secondGame))
  assert.ok(isComplete(tally, mission))
})

test("o Dia das Mulheres aceita jogos de qualquer gênero com a etiqueta de protagonista mulher", () => {
  const mission = draftWeek(new Date("2027-03-08")).at(-1)
  const protagonist = { ...firstGame, femaleProtagonist: true }
  const anotherGenre = { ...wrongGenre, femaleProtagonist: true }
  const supportingCharacter = { ...secondGame, femaleProtagonist: false }
  const tick = (tally, at, game) => advanceTally(tally, mission, 0, observed(at - 1, game), observed(at, game))
  assert.equal(tick(emptyTally, 1, firstGame).time, 0)
  assert.equal(tick(emptyTally, 1, supportingCharacter).time, 0)
  assert.equal(tick(tick(emptyTally, 1, protagonist), 2, anotherGenre).time, 2 * minute)

  const card = boardCard({ id: "board", closesAt: new Date("2027-03-15T03:00:00Z"), missions: [null, null, mission] })
  const { content } = card.components[0].toJSON().components[0]
  assert.match(content, /\*\*20 min\*\*/)
  assert.match(content, /Protagonista mulher/)
  assert.match(content, /igdb\.com\/categories\/female-protagonist/)
  assert.match(content, /15\/03\/2027/)
})

test("duas sessões exigem o mesmo jogo e uma pausa visível de 15 minutos", () => {
  const mission = { ...basicMission, mode: "sessions", genreId: 31 }
  let previous
  let tally = emptyTally
  let clock = 0
  const play = (game, observations) => {
    for (let index = 0; index < observations; index++) {
      const next = observed(clock++, game)
      tally = advanceTally(tally, mission, 0, previous, next)
      previous = next
    }
  }

  play(firstGame, 3)
  assert.equal(tally.sessions, 1)
  play(undefined, 16)
  play(firstGame, 4)
  assert.equal(tally.sessions, 1)
  play(null, 10)
  play(firstGame, 4)
  assert.equal(tally.sessions, 1)
  play(secondGame, 15)
  assert.equal(tally.sessions, 1)
  play(firstGame, 3)
  assert.ok(isComplete(tally, mission))
})

test("a missão de dois jogos exige o tempo mínimo em dois IDs do catálogo", () => {
  const mission = { ...basicMission, mode: "games", genreId: 31 }
  let tally = emptyTally
  for (let tick = 1; tick <= 5; tick++) {
    tally = advanceTally(tally, mission, 0, observed(tick - 1, firstGame), observed(tick, firstGame))
  }
  assert.ok(!isComplete(tally, mission))
  tally = advanceTally(tally, mission, 0, observed(6, secondGame), observed(7, secondGame))
  assert.ok(!isComplete(tally, mission))
  tally = advanceTally(tally, mission, 0, observed(7, secondGame), observed(8, secondGame))
  assert.ok(isComplete(tally, mission))
})

test("presença visível distingue jogo, pausa e ausência de informação", () => {
  const active = { name: "Jogo", type: ActivityType.Playing }
  assert.equal(playingName({ status: "online", activities: [active] }), "Jogo")
  assert.equal(playingName({ status: "idle", activities: [{ name: "Música", type: ActivityType.Listening }] }), null)
  assert.equal(playingName({ status: "offline", activities: [active] }), undefined)
  assert.equal(playingName({ status: "online", activities: [active, { ...active, name: "Outro" }] }), undefined)
})

test("busca do IGDB usa autenticação, aceita aliases e rejeita títulos ambíguos", async (t) => {
  const oldId = process.env.IGDB_CLIENT_ID
  const oldSecret = process.env.IGDB_CLIENT_SECRET
  process.env.IGDB_CLIENT_ID = "mock-client"
  process.env.IGDB_CLIENT_SECRET = "mock-secret"
  t.after(() => {
    if (oldId === undefined) delete process.env.IGDB_CLIENT_ID
    else process.env.IGDB_CLIENT_ID = oldId
    if (oldSecret === undefined) delete process.env.IGDB_CLIENT_SECRET
    else process.env.IGDB_CLIENT_SECRET = oldSecret
  })
  const game = { id: 321, name: "Jogo ™", slug: "jogo", genres: [31], alternative_names: [{ name: "Outro título" }], keywords: [{ slug: "female-protagonist" }] }
  const edition = { id: 323, name: "Edição", slug: "edicao", version_parent: { id: game.id, keywords: game.keywords } }
  const fetch = t.mock.method(globalThis, "fetch", async (url, request) => {
    if (url.startsWith("https://id.twitch.tv/")) {
      assert.equal(request.body.get("grant_type"), "client_credentials")
      return Response.json({ access_token: "mock-token", expires_in: 3600 })
    }
    assert.equal(url, "https://api.igdb.com/v4/games")
    assert.equal(request.headers.Authorization, "Bearer mock-token")
    assert.match(request.body, /keywords\.slug/)
    return Response.json([request.body.includes('"Edição"') ? edition : game])
  })
  assert.equal((await catalogGame("jogo")).id, game.id)
  const results = await Promise.all([resolvePlayingGame("Outro título"), resolvePlayingGame("Outro título")])
  assert.ok(results.every((result) => result?.id === game.id && result.femaleProtagonist))
  assert.equal(fetch.mock.callCount(), 3)
  assert.equal((await resolvePlayingGame("Edição")).femaleProtagonist, true)
  const other = { ...game, id: 322, name: "Jogo" }
  assert.equal(matchGame("Jogo", [game, other]), null)
  assert.equal(matchGame("Jogo", [game, { ...other, version_parent: game.id }]).id, game.id)
})

test("aceite é idempotente, limitado ao servidor e deixa progresso privado", async (t) => {
  const board = { id: "board", guildId: "guild", closesAt: new Date(Date.now() + minute), missions: [basicMission, basicMission, basicMission] }
  const originalFind = prisma.sidequestBoard.findUnique
  const originalUpsert = prisma.sidequestProgress.upsert
  t.after(() => {
    prisma.sidequestBoard.findUnique = originalFind
    prisma.sidequestProgress.upsert = originalUpsert
  })
  prisma.sidequestBoard.findUnique = async ({ where }) =>
    where.guildId === board.guildId && where.id === board.id && where.closesAt.gt < board.closesAt ? board : null
  const accepted = new Map()
  prisma.sidequestProgress.upsert = async ({ create, update }) => {
    const key = `${create.boardId}/${create.userId}/${create.slot}`
    assert.deepEqual(update, {})
    if (!accepted.has(key)) accepted.set(key, create)
    return accepted.get(key)
  }
  await assert.rejects(acceptSidequest("outro", "board", "member", 0), /semana já terminou/)
  await assert.rejects(acceptSidequest("guild", "board", "member", 3), /Escolha/)
  await Promise.all([
    acceptSidequest("guild", "board", "member", 0),
    acceptSidequest("guild", "board", "member", 0),
  ])
  assert.equal(accepted.size, 1)
  const actions = (payload) => payload.components[0].toJSON().components.filter(({ type }) => type === ComponentType.ActionRow)
  const publicCard = boardCard(board)
  const privateCard = boardCard(board, [{ ...accepted.values().next().value, completedAt: null }])
  assert.equal(publicCard.flags, MessageFlags.IsComponentsV2)
  assert.equal(actions(publicCard)[0].components[0].disabled, false)
  assert.equal(actions(privateCard)[0].components[0].disabled, true)
})
