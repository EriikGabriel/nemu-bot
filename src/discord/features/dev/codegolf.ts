import { createHash } from "node:crypto"
import { createKeyedQueue } from "@lib/keyedQueue.js"
import { saoPaulo as timezone, weekWindow } from "@lib/saoPauloCalendar.js"
import { panelCard } from "@shared/panels.js"
import { type Client, type Guild, RESTJSONErrorCodes } from "discord.js"
import cron from "node-cron"
import { prisma } from "#database"
import { reconcileChallengeRole } from "./challengeRole.js"
import { devChallenge, gradeAnswer, nextDevChallenge, stageLabels, stagePoints, type DevChallenge } from "./devChallenges.js"
import { challengeCard, challengeColor, type ChallengeRound } from "./devChallengeUi.js"

const serialize = createKeyedQueue()

export class CodegolfError extends Error {}

export { weekWindow } from "@lib/saoPauloCalendar.js"

export function devRankings(entries: { userId: string; stage: number; points: number; createdAt: Date }[]) {
  type PlayerScore = { userId: string; points: number; stages: number[]; reachedAt: number }
  const players = new Map<string, PlayerScore>()
  for (const { userId, stage, points, createdAt } of entries) {
    const player = players.get(userId) ?? { userId, points: 0, stages: [0, 0, 0], reachedAt: 0 }
    player.points += points
    player.stages[stage] = points
    if (points > 0) player.reachedAt = Math.max(player.reachedAt, createdAt.getTime())
    players.set(userId, player)
  }
  const compare = (left: PlayerScore, right: PlayerScore) =>
    right.points - left.points || right.stages[2] - left.stages[2] ||
    right.stages[1] - left.stages[1] || left.reachedAt - right.reachedAt || left.userId.localeCompare(right.userId)
  return [...players.values()].sort(compare).map((player, index) => ({ ...player, position: index + 1 }))
}

function resultsCard(quiz: DevChallenge, rankings: ReturnType<typeof devRankings>) {
  const total = quiz.stages.reduce((sum, stage) => sum + stagePoints(stage), 0)
  const visible = rankings.slice(0, 15).map(({ position, userId, points, stages }) =>
    `**${position}.º** <@${userId}> · **${points}/${total} Nemu Points** · ${stages.join(" / ")}`,
  )
  const solutions = quiz.stages.map((stage, index) => {
    const { answer } = stage
    const value = answer.type === "choice"
      ? answer.value
      : JSON.stringify(Object.fromEntries(Object.entries(answer.checks).map(([key, item]) => [key, item.value])))
    return `**${stageLabels[index]} · ${stage.title}**\n\`${value}\`\n${stage.explanation}`
  })
  const body = [
    rankings[0]?.points > 0 ? `🏆 **Campeão da semana** · <@${rankings[0].userId}>` : "",
    "### Placar semanal",
    visible.join("\n") || "Ninguém enviou respostas nesta rodada.",
    rankings.length > visible.length ? `+ ${rankings.length - visible.length} participante(s)` : "",
    "### Gabarito",
    solutions.join("\n\n"),
  ].filter(Boolean).join("\n")
  return panelCard(challengeColor, `Resultado · ${quiz.title}`, body)
}

async function announce(
  guild: Guild,
  channelId: string,
  round: ChallengeRound,
  quiz: DevChallenge,
  winnerRoleId: string | null,
  rankings?: ReturnType<typeof devRankings>,
) {
  const phase = rankings ? "closed" : "challenge-weekly"
  if (round.messagePhase === phase && round.messageChannelId === channelId) return

  const channel = await guild.channels.fetch(channelId)
  if (!channel?.isSendable() || !("messages" in channel))
    throw new CodegolfError("O canal do Desafio Dev está indisponível.")
  const payload = rankings ? resultsCard(quiz, rankings) : challengeCard(round, quiz, winnerRoleId)
  let messageId = round.messageChannelId === channelId ? round.messageId : null
  if (messageId) {
    try {
      await channel.messages.edit(messageId, { ...payload, content: null, embeds: [] })
    } catch (error) {
      if ((error as { code?: number }).code !== RESTJSONErrorCodes.UnknownMessage) throw error
      messageId = null
    }
  }
  if (!messageId) {
    const nonce = createHash("sha256").update(`${round.id}:${channelId}:${phase}`).digest("hex").slice(0, 24)
    const message = await channel.send({ ...payload, nonce, enforceNonce: true })
    messageId = message.id
  }
  await prisma.codegolfRound.update({
    where: { id: round.id },
    data: { messageId, messageChannelId: channelId, messagePhase: phase },
  })
}

export function syncCodegolf(guild: Guild, { channelId, winnerRoleId }: { channelId?: string; winnerRoleId?: string } = {}) {
  return serialize(guild.id, async () => {
    let game = channelId
      ? await prisma.codegolfGame.upsert({
          where: { guildId: guild.id },
          create: { guildId: guild.id, channelId, winnerRoleId },
          update: { channelId, winnerRoleId },
          include: { round: true },
        })
      : await prisma.codegolfGame.findUnique({ where: { guildId: guild.id }, include: { round: true } })
    if (!game) {
      if (winnerRoleId) throw new CodegolfError("Configure o canal do desafio antes do cargo de campeão.")
      return null
    }
    if (!channelId && winnerRoleId && winnerRoleId !== game.winnerRoleId) {
      game = await prisma.codegolfGame.update({
        where: { guildId: guild.id },
        data: { winnerRoleId },
        include: { round: true },
      })
    }
    async function syncRole() {
      if (!game) return
      await reconcileChallengeRole(guild, game).catch((error) =>
        console.error("[Desafio Dev] Falha ao atualizar cargo de campeão", guild.id, error),
      )
    }

    let previous = game.round
    const now = new Date()
    const window = weekWindow(now)
    const existing = devChallenge.safeParse(previous?.challenge).data
    if (previous?.period.length === 7 && existing && now < previous.closesAt) {
      previous = await prisma.codegolfRound.update({
        where: { id: previous.id },
        data: { period: window.period, votingAt: window.closesAt, closesAt: window.closesAt, messagePhase: null },
      })
    }
    if (previous?.period === window.period && existing) {
      if (winnerRoleId) previous.messagePhase = null
      await announce(guild, game.channelId, previous, existing, game.winnerRoleId)
      await syncRole()
      return { round: previous, quiz: existing, winnerRoleId: game.winnerRoleId }
    }

    let winnerUserId: string | null = null
    if (previous && existing) {
      const entries = await prisma.devChallengeAnswer.findMany({
        where: { roundId: previous.id },
        select: { userId: true, stage: true, points: true, createdAt: true },
      })
      const rankings = devRankings(entries)
      await announce(guild, game.channelId, previous, existing, game.winnerRoleId, rankings)
      if (previous.period.length === 10 && weekWindow(previous.closesAt).period === window.period && rankings[0]?.points > 0)
        winnerUserId = rankings[0].userId
    }
    const { cursor, challenge: quiz } = nextDevChallenge(previous && existing ? previous.cursor + 1 : 0)
    const previousPost = previous && !existing && now < previous.closesAt ? previous : null
    const round = await prisma.$transaction(async (transaction) => {
      if (previous) await transaction.codegolfRound.delete({ where: { id: previous.id } })
      await transaction.codegolfGame.update({ where: { guildId: guild.id }, data: { winnerUserId } })
      return transaction.codegolfRound.create({
        data: {
          guildId: guild.id,
          period: window.period,
          votingAt: window.closesAt,
          closesAt: window.closesAt,
          cursor,
          challenge: quiz,
          messageId: previousPost?.messageId,
          messageChannelId: previousPost?.messageChannelId,
        },
      })
    })
    game.winnerUserId = winnerUserId
    await announce(guild, game.channelId, round, quiz, game.winnerRoleId)
    await syncRole()
    return { round, quiz, winnerRoleId: game.winnerRoleId }
  })
}

export async function getActiveRound(guildId: string, roundId: string) {
  const round = await prisma.codegolfRound.findUnique({
    where: { guildId },
    include: { game: { select: { winnerRoleId: true } } },
  })
  const quiz = devChallenge.safeParse(round?.challenge).data
  if (!round || round.id !== roundId || new Date() >= round.closesAt || !quiz)
    throw new CodegolfError("Esta rodada mudou ou terminou. Abra a atual com /dev challenge.")
  return { round, quiz }
}

export async function getDevStage(guildId: string, roundId: string, stage: number) {
  const { quiz } = await getActiveRound(guildId, roundId)
  const question = quiz.stages[stage]
  if (!question) throw new CodegolfError("Escolha uma das etapas no painel do desafio.")
  return question
}

export function submitDevAnswer(guildId: string, roundId: string, userId: string, stage: number, answer: string, via: "choice" | "modal") {
  return serialize(guildId, async () => {
    const question = await getDevStage(guildId, roundId, stage)
    if ((question.answer.type === "choice") !== (via === "choice"))
      throw new CodegolfError("Abra a etapa novamente para responder no formato correto.")
    const points = gradeAnswer(question, answer)
    if (points === null)
      throw new CodegolfError("Use uma das alternativas ou envie um objeto JSON com os campos indicados na etapa.")
    const { count } = await prisma.devChallengeAnswer.createMany({
      data: { roundId, userId, stage, points },
      skipDuplicates: true,
    })
    if (!count) throw new CodegolfError("Você já enviou sua resposta final desta etapa.")
  })
}

export function startCodegolfJob(client: Client<true>) {
  const run = async () => {
    const games = await prisma.codegolfGame.findMany({ select: { guildId: true } })
    for (const { guildId } of games) {
      const guild = client.guilds.cache.get(guildId)
      if (guild) await syncCodegolf(guild).catch((error) => console.error("[Desafio Dev] Falha na rodada", guildId, error))
    }
  }
  const tick = () => run().catch((error) => console.error("[Desafio Dev] Falha no agendamento", error))
  cron.schedule("*/15 * * * *", tick, { timezone, noOverlap: true })
  void tick()
}
