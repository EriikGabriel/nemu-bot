import assert from "node:assert/strict"
import { test } from "node:test"
import { ActivityType } from "discord.js"

const { nemuPresence, planNemuSession } = await import("../build/discord/features/nemu/presence.js")
const { popularGameNames } = await import("../build/lib/igdb.js")

const hour = 3600000
const localTime = (time) => new Date(`2026-12-18T${time}:00-03:00`)

test("a rotina favorece o sono de manhã, o jogo à noite e restringe o VS Code à noite", () => {
  const counts = (time) => {
    const counts = { sleeping: 0, playing: 0, coding: 0, available: 0 }
    for (let index = 0; index < 100; index++) {
      const { habit } = planNemuSession(localTime(time), () => (index + 0.5) / 100)
      counts[habit]++
    }
    return counts
  }
  const morning = counts("06:00")
  const afternoon = counts("14:00")
  const evening = counts("19:00")
  assert.ok(morning.sleeping > afternoon.sleeping && morning.sleeping > evening.sleeping)
  assert.ok(evening.playing > afternoon.playing && afternoon.playing > morning.playing)
  assert.ok(evening.coding > 0 && evening.coding < evening.available)
  for (const time of ["00:00", "05:59", "13:59", "18:59"]) assert.equal(counts(time).coding, 0)
  const beforeMidnight = localTime("23:59")
  const { habit, until } = planNemuSession(beforeMidnight, () => 0.84)
  assert.equal(habit, "coding")
  assert.equal(until, beforeMidnight.getTime() + 60_000)
  const morningTime = localTime("06:00")
  assert.equal(planNemuSession(morningTime, () => 0).until, morningTime.getTime() + 1.5 * hour)
})

test("os hábitos definem o status e limpam ou trocam a atividade", () => {
  assert.deepEqual(nemuPresence("sleeping"), { status: "idle", afk: true, activities: [] })
  assert.deepEqual(nemuPresence("available"), { status: "online", activities: [] })
  assert.deepEqual(nemuPresence("playing"), nemuPresence("available"))
  const playing = nemuPresence("playing", ["Primeiro", "Segundo"], "Primeiro", () => 0)
  assert.deepEqual(playing, { status: "dnd", activities: [{ type: ActivityType.Playing, name: "Segundo" }] })
  const coding = nemuPresence("coding", [], undefined, () => 0)
  assert.equal(coding.status, "dnd")
  assert.equal(coding.activities[0].type, ActivityType.Custom)
  assert.match(coding.activities[0].state, /Codando meu caderno de sidequests no VS Code/)
})

test("o PopScore limita a escolha aos dez jogos por visitas e usa cache até a virada em São Paulo", async (t) => {
  const credentials = ["IGDB_CLIENT_ID", "IGDB_CLIENT_SECRET"]
  for (const variable of credentials) {
    const original = process.env[variable]
    process.env[variable] = "test"
    t.after(() => {
      if (original === undefined) delete process.env[variable]
      else process.env[variable] = original
    })
  }
  const ids = Array.from({ length: 10 }, (_, i) => i + 1)
  let queries = 0
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://id.twitch.tv/oauth2/token") return Response.json({ access_token: "test", expires_in: 3600 })
    queries++
    assert.equal(options.headers.Authorization, "Bearer test")
    if (url.endsWith("/popularity_primitives")) {
      assert.match(options.body, /where popularity_type = 1; sort value desc; limit 10;/)
      return Response.json([...ids, 11].map((game_id) => ({ game_id })))
    }
    assert.equal(url, "https://api.igdb.com/v4/games")
    assert.match(options.body, /where id = \(1,2,3,4,5,6,7,8,9,10\)/)
    return Response.json([11, ...ids.toReversed()].map((id) => ({ id, name: `Jogo ${id}` })))
  })

  const expected = ids.map((id) => `Jogo ${id}`)
  assert.deepEqual(await popularGameNames(localTime("20:00")), expected)
  assert.deepEqual(await popularGameNames(localTime("23:59")), expected)
  assert.equal(queries, 2)
  assert.deepEqual(await popularGameNames(new Date("2026-12-19T03:00:00Z")), expected)
  assert.equal(queries, 4)
})
