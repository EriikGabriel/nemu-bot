import { type Guild, PermissionFlagsBits } from "discord.js"
import { prisma } from "#database"
import { cinemaChannel } from "./channel.js"
import { votingResult } from "./cinemaRules.js"
import { lockCinemaTransaction } from "./locks.js"
import { cinemaBallot, cinemaSelectionKey } from "./selection.js"

export async function openCinemaPoll(
  guild: Guild,
  minutes: number,
  sessionAt: Date,
  expectedSelection?: string,
) {
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 10080)
    throw new Error("Informe uma duração de 1 minuto a 7 dias.")
  const endsAt = new Date(Date.now() + minutes * 60000)
  if (sessionAt <= endsAt) throw new Error("A sessão precisa ser depois do encerramento da votação.")
  const settings = await prisma.cinemaSettings.findUniqueOrThrow({ where: { guildId: guild.id } })
  const channel = await cinemaChannel(guild, settings.channelId)
  const me = await guild.members.fetchMe()
  // PinMessages é o nome atual da permissão no discord.js; ManageMessages continua aceito em versões anteriores.
  const pinPermission = PermissionFlagsBits.PinMessages ?? PermissionFlagsBits.ManageMessages
  if (!channel.permissionsFor(me)?.has(pinPermission))
    throw new Error("O bot precisa de Fixar mensagens no canal para manter o vencedor em cartaz.")
  return prisma.$transaction(async (tx) => {
    await lockCinemaTransaction(tx, guild.id)
    const active = await tx.cinemaPoll.findFirst({
      where: {
        guildId: guild.id,
        OR: [{ status: { in: ["OPEN", "TIE", "NO_VOTES"] } }, { needsPublish: true }],
      },
    })
    if (active) throw new Error("Há uma votação aberta ou aguardando escolha. Use /cinema panel.")
    const { movies, ticket } = await cinemaBallot(tx, guild.id)
    if (expectedSelection && cinemaSelectionKey(movies, settings, ticket?.id) !== expectedSelection)
      throw new Error("A seleção mudou desde a prévia. Prepare a votação novamente para conferir os filmes.")
    const poll = await tx.cinemaPoll.create({
      data: {
        guildId: guild.id,
        channelId: settings.channelId,
        voiceChannelId: settings.voiceChannelId,
        endsAt,
        sessionAt,
        options: { create: movies },
      },
    })
    if (ticket) await tx.nemuShopOrder.update({ where: { id: ticket.id }, data: { pollId: poll.id } })
    return poll
  })
}

export async function castCinemaVote(guildId: string, pollId: string, userId: string, optionId: string) {
  return prisma.$transaction(async (tx) => {
    await lockCinemaTransaction(tx, guildId)
    const poll = await tx.cinemaPoll.findUnique({
      where: { id: pollId },
      include: { options: { select: { id: true } } },
    })
    if (!poll || poll.guildId !== guildId || poll.status !== "OPEN" || poll.endsAt <= new Date())
      throw new Error("Esta votação já terminou ou não pertence a este servidor.")
    if (!poll.options.some((option) => option.id === optionId))
      throw new Error("Opção inválida para esta votação.")
    await tx.cinemaVote.upsert({
      where: { pollId_userId: { pollId, userId } },
      create: { pollId, userId, optionId },
      update: { optionId },
    })
  })
}

export async function finishCinemaPoll(guildId: string, pollId: string, choice?: number, cancel = false) {
  return prisma.$transaction(async (tx) => {
    await lockCinemaTransaction(tx, guildId)
    const poll = await tx.cinemaPoll.findUniqueOrThrow({
      where: { id: pollId },
      include: { options: true, votes: { select: { optionId: true } } },
    })
    if (poll.guildId !== guildId) throw new Error("Votação de outro servidor.")
    if (!["OPEN", "TIE", "NO_VOTES"].includes(poll.status)) return poll

    if (cancel) {
      await tx.nemuShopOrder.updateMany({ where: { pollId, kind: "ticket" }, data: { pollId: null } })
      return tx.cinemaPoll.update({
        where: { id: pollId },
        data: { status: "CANCELLED", needsPublish: true },
      })
    }

    const result = votingResult(
      poll.options.map((o) => o.id),
      poll.votes,
    )
    let winnerId = result.winnerId

    if (choice !== undefined) {
      if (poll.status === "OPEN") throw new Error("Encerre a votação antes de escolher o vencedor.")
      const option = poll.options.find((o) => o.tmdbId === choice)
      if (!option || (poll.status === "TIE" && !result.leaders.includes(option.id)))
        throw new Error("Escolha um filme empatado; sem votos, escolha qualquer opção da votação.")
      winnerId = option.id
    }

    const updated = await tx.cinemaPoll.update({
      where: { id: pollId },
      data: { status: winnerId ? "CLOSED" : result.status, winnerId, needsPublish: true },
    })
    if (winnerId) await tx.nemuShopOrder.updateMany({
      where: { pollId, kind: "ticket", fulfilledAt: null },
      data: { fulfilledAt: new Date() },
    })
    if (winnerId) await tx.cinemaMovie.deleteMany({ where: { guildId } })
    return updated
  })
}

export async function latestCinemaPoll(guildId: string) {
  return prisma.cinemaPoll.findFirst({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    include: { options: true, votes: { select: { optionId: true } } },
  })
}
