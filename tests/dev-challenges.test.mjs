import assert from "node:assert/strict"
import { test } from "node:test"
import { ButtonStyle, ComponentType, MessageFlags } from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"

const { prisma } = await import("../build/database/index.js")
const { submitDevAnswer } = await import("../build/discord/features/dev/codegolf.js")
const { challengeCard } = await import("../build/discord/features/dev/devChallengeUi.js")
const { gradeAnswer, devChallenge, devChallengeCount, nextDevChallenge, stagePoints } =
  await import("../build/discord/features/dev/devChallenges.js")
const { handleCodegolfInteraction } = await import("../build/discord/events/dev/codegolf.js")

const closesAt = () => new Date(Date.now() + 60_000)
const newRound = (index) => ({ id: "round", challenge: nextDevChallenge(index).challenge, closesAt: closesAt() })
const elements = (payload) => payload.components[0].toJSON().components
const rows = (payload) => elements(payload).filter(({ type }) => type === ComponentType.ActionRow)
const lines = (payload) => elements(payload).filter(({ type }) => type === ComponentType.TextDisplay).map(({ content }) => content).join("\n")

test("as 54 rodadas garantem um ano, com gabaritos locais e crédito parcial", () => {
  assert.equal(devChallengeCount, 54)
  const titles = new Set()
  for (let index = 0; index < devChallengeCount; index++) {
    const { challenge } = nextDevChallenge(index)
    assert.ok(devChallenge.safeParse(challenge).success)
    titles.add(challenge.title)
    assert.ok(challenge.stages.filter(({ answer }) => answer.type === "parts").length >= 2)
    assert.deepEqual(challenge.stages.map(stagePoints), [5, 10, 15])
    for (const stage of challenge.stages) {
      const source = stage.answer.type === "parts"
        ? JSON.stringify(Object.fromEntries(Object.entries(stage.answer.checks).map(([key, check]) => [key, check.value])))
        : stage.answer.value
      assert.equal(gradeAnswer(stage, source), stagePoints(stage), stage.title)
    }
  }
  assert.equal(titles.size, devChallengeCount)
  assert.deepEqual(nextDevChallenge(devChallengeCount), nextDevChallenge(0))
  const checkpoint = nextDevChallenge(0).challenge.stages[1]
  assert.equal(gradeAnswer(checkpoint, '{"gasto":8,"ana":16}'), 2)
  assert.equal(gradeAnswer(checkpoint, '{"gasto":"8"}'), 0)
  assert.equal(gradeAnswer(checkpoint, '["inválido"]'), null)
})

test("o bot valida o servidor e registra só um envio final em cada etapa", async () => {
  prisma.codegolfRound.findUnique = async ({ where }) => where.guildId === "guild" ? newRound(0) : null
  const answers = new Map()
  prisma.devChallengeAnswer.createMany = async ({ data }) => {
    const key = `${data.userId}/${data.stage}`
    if (answers.has(key)) return { count: 0 }
    answers.set(key, data.points)
    return { count: 1 }
  }
  await assert.rejects(submitDevAnswer("outra", "round", "jogador", 2, "{}", "modal"), /mudou ou terminou/)
  await assert.rejects(submitDevAnswer("guild", "round", "jogador", 2, "{}", "modal"), /objeto JSON/)
  await submitDevAnswer("guild", "round", "jogador", 2, '{"gelo":3,"total":9}', "modal")
  await assert.rejects(submitDevAnswer("guild", "round", "jogador", 2, '{"fogo":6}', "modal"), /já enviou/)
  assert.deepEqual([...answers.values()], [6])
})

test("o painel tem a ajuda no botão e abre a etapa com alternativas clicáveis", async () => {
  const round = newRound(2)
  prisma.codegolfRound.findUnique = async () => round
  prisma.devChallengeAnswer.findUnique = async () => null
  prisma.devChallengeAnswer.createMany = async ({ data }) => {
    assert.equal(data.points, 5)
    return { count: 1 }
  }
  const [easy, medium, hard, help] = rows(challengeCard(round, round.challenge, "champion"))[0].components
  assert.deepEqual([easy.style, medium.style, hard.style], [ButtonStyle.Success, ButtonStyle.Primary, ButtonStyle.Danger])
  assert.match(lines(challengeCard(round, round.challenge, "champion")), /<@&champion>/)
  assert.equal(help.label, "Como jogar")
  const base = {
    user: { id: "member" }, guildId: "guild",
    isButton: () => true, isModalSubmit: () => false,
    message: { flags: { has: () => false } },
    deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
  }
  await handleCodegolfInteraction({
    ...base, customId: help.custom_id,
    reply: async (payload) => {
      assert.ok(payload.flags.includes(MessageFlags.Ephemeral))
      assert.match(lines(payload), /Como jogar/)
    },
  })
  let view
  await handleCodegolfInteraction({ ...base, customId: easy.custom_id, editReply: async (payload) => { view = payload } })
  assert.match(lines(view), /Expiração no limite/)
  const [a, b, c, d] = rows(view)[0].components
  assert.deepEqual([a.label, b.label, c.label, d.label], ["A", "B", "C", "D"])
  await handleCodegolfInteraction({
    ...base,
    customId: c.custom_id,
    deferUpdate: async () => {},
    editReply: async (payload) => assert.match(lines(payload), /alternativa \*\*C\*\*/),
  })
})

test("as questões abertas mantêm o modal e mostram o formato e a pontuação por campo", async () => {
  const round = newRound(0)
  prisma.codegolfRound.findUnique = async () => round
  prisma.devChallengeAnswer.findUnique = async () => null
  prisma.devChallengeAnswer.createMany = async ({ data }) => {
    assert.equal(data.points, 2)
    return { count: 1 }
  }
  const [stage] = rows(challengeCard(round, round.challenge))[0].components
  const base = {
    user: { id: "member" }, guildId: "guild",
    isButton: () => true, isModalSubmit: () => false,
    message: { flags: { has: () => true } },
    deferReply: async () => assert.fail("A navegação privada deve atualizar o painel atual."),
    deferUpdate: async () => {},
  }
  let view
  await handleCodegolfInteraction({ ...base, customId: stage.custom_id, editReply: async (payload) => { view = payload } })
  assert.match(lines(view), /Campos do objeto JSON/)
  const [respond] = rows(view)[0].components
  assert.equal(respond.label, "Responder em JSON")
  let modal
  await handleCodegolfInteraction({ ...base, customId: respond.custom_id, showModal: async (value) => { modal = value.toJSON() } })
  await handleCodegolfInteraction({
    ...base,
    isButton: () => false, isModalSubmit: () => true, customId: modal.custom_id,
    deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
    fields: { getTextInputValue: () => '{"placar":10}' },
    editReply: async (payload) => assert.match(lines(payload), /Resposta registrada/),
  })
})
