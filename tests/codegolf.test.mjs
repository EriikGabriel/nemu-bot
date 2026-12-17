import assert from "node:assert/strict"
import { test } from "node:test"
import { MessageFlags } from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"

const { prisma } = await import("../build/database/index.js")
const { devRankings, getActiveRound, weekWindow, syncCodegolf } = await import("../build/discord/features/dev/codegolf.js")
const { nextDevChallenge } = await import("../build/discord/features/dev/devChallenges.js")
const { reconcileChallengeRole } = await import("../build/discord/features/dev/challengeRole.js")

const closesAt = new Date("2027-02-01T03:00:00Z")
const { challenge } = nextDevChallenge(0)

function fakeGame(initialRound, settings = {}) {
  const game = { guildId: "server", channelId: "channel", round: initialRound, ...settings }
  const posts = []
  const removed = []
  const channel = {
    isSendable: () => true,
    messages: { edit: async (id, payload) => posts.push([id, payload]) },
    send: async (payload) => { posts.push(["novo", payload]); return { id: "new-post" } },
  }
  const guild = { id: "server", channels: { fetch: async () => channel } }
  prisma.codegolfGame.findUnique = async () => game
  prisma.codegolfRound.findUnique = async () => game.round
  prisma.codegolfRound.update = async ({ data }) => Object.assign(game.round, data)
  prisma.codegolfGame.update = async ({ data }) => Object.assign(game, data)
  prisma.$transaction = async (run) => run({
    codegolfGame: { update: prisma.codegolfGame.update },
    codegolfRound: {
      delete: async ({ where }) => { removed.push(where.id); game.round = null },
      create: async ({ data }) => (game.round = { id: "new", ...data }),
    },
  })
  return { guild, game, posts, removed }
}

function serialized(payload) {
  return JSON.stringify(payload.components.map((item) => item.toJSON()))
}

test("a rodada muda na segunda à meia-noite de São Paulo", () => {
  assert.equal(weekWindow(new Date("2027-02-01T02:59:59Z")).period, "2027-01-25")
  assert.equal(weekWindow(new Date("2027-02-01T03:00:00Z")).period, "2027-02-01")
  assert.equal(weekWindow(new Date("2027-02-01T03:00:00Z")).closesAt.toISOString(), "2027-02-08T03:00:00.000Z")
})

test("a renovação descarta a rodada antiga mesmo se já houver envios e reaproveita o anúncio", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-10T03:00:00Z") })
  const { guild, posts, removed } = fakeGame({
    id: "old", cursor: 4, period: "2027-01", messageId: "post", messageChannelId: "channel",
    challenge: { ...challenge, revision: 2 }, closesAt,
  })
  prisma.devChallengeAnswer.findMany = async () => assert.fail("A rodada antiga não deve gerar placar.")
  const result = await syncCodegolf(guild)

  assert.equal(result.quiz.title, "Checkpoint fantasma")
  assert.deepEqual(removed, ["old"])
  assert.equal(posts[0][0], "post")
  assert.equal(posts[0][1].flags, MessageFlags.IsComponentsV2)
  assert.equal(posts[0][1].content, null)
  assert.deepEqual(posts[0][1].embeds, [])
  assert.match(serialized(posts[0][1]), /Checkpoint fantasma/)
  await assert.rejects(getActiveRound("server", "old"), /mudou ou terminou/)
  await syncCodegolf(guild)
  assert.equal(posts.length, 1)
})

test("a virada fecha a rodada semanal, registra o campeão e publica o gabarito", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: closesAt })
  const { guild, game, posts, removed } = fakeGame({
    id: "old", cursor: 0, period: "2027-01-25", messageId: "post", messageChannelId: "channel", challenge, closesAt,
  })
  prisma.devChallengeAnswer.findMany = async ({ where }) => {
    assert.equal(where.roundId, "old")
    return [{ userId: "member", stage: 2, points: 15, createdAt: new Date("2027-01-28T09:00:00Z") }]
  }
  const result = await syncCodegolf(guild)
  assert.equal(posts[0][0], "post")
  assert.match(serialized(posts[0][1]), /<@member>.*15\/30.*Gabarito/s)
  assert.equal(posts[1][0], "novo")
  assert.equal(result.quiz.title, "Patch de meia-noite")
  assert.equal(game.winnerUserId, "member")
  assert.deepEqual(removed, ["old"])
})

test("o placar desempata pelas etapas e pelo horário da última resposta que pontuou", () => {
  const ranks = devRankings([
    { userId: "a", stage: 1, points: 8, createdAt: new Date(0) },
    { userId: "b", stage: 2, points: 8, createdAt: new Date(50) },
    { userId: "c", stage: 2, points: 8, createdAt: new Date(10) },
    { userId: "c", stage: 1, points: 0, createdAt: new Date(90) },
    { userId: "d", stage: 0, points: 5, createdAt: new Date(0) },
    { userId: "d", stage: 1, points: 3, createdAt: new Date(0) },
  ])
  assert.deepEqual(ranks.map(({ userId, points, position }) => [userId, points, position]), [
    ["c", 8, 1], ["b", 8, 2], ["a", 8, 3], ["d", 8, 4],
  ])
})

test("o cargo decorativo passa do campeão anterior para o próximo e sai quando não há vencedor", async () => {
  const game = {
    guildId: "server",
    winnerRoleId: "trophy",
    winnerUserId: "novo",
    awardedRoleId: "trophy",
    awardedUserId: "anterior",
  }
  const calls = []
  const winners = new Map([
    ["anterior", new Set(["trophy"])],
    ["novo", new Set()],
  ])
  const guild = {
    id: "server",
    channels: { cache: [] },
    roles: { fetch: async () => role },
    members: {
      fetch: async ({ user }) => ({
        roles: {
          cache: winners.get(user),
          remove: async (roleId) => { calls.push(["remove", user, roleId]); winners.get(user).delete(roleId) },
          add: async (roleId) => { calls.push(["add", user, roleId]); winners.get(user).add(roleId) },
        },
      }),
    },
  }
  const role = { id: "trophy", guild, editable: true, managed: false, permissions: { bitfield: 0n } }
  prisma.codegolfGame.update = async ({ data }) => Object.assign(game, data)

  await reconcileChallengeRole(guild, game)
  await reconcileChallengeRole(guild, game)
  assert.deepEqual(calls, [["remove", "anterior", "trophy"], ["add", "novo", "trophy"]])
  assert.equal(game.awardedUserId, "novo")

  game.winnerUserId = null
  await reconcileChallengeRole(guild, game)
  assert.deepEqual(calls.at(-1), ["remove", "novo", "trophy"])
  assert.equal(game.awardedUserId, null)
})
