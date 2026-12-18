import { createHash } from "node:crypto"
import { prisma } from "#database"
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  StringSelectMenuBuilder,
  PermissionFlagsBits,
  type Client,
  type Guild,
} from "discord.js"
import cron from "node-cron"
import type { Prisma } from "@database/prisma/client.js"
import { createKeyedQueue } from "@lib/keyedQueue.js"
import { votingResult } from "./cinemaRules.js"
import { movieDetails } from "./tmdb.js"
import { ticketForLineup } from "@features/nemu/shop.js"

export const withCinemaLock = createKeyedQueue()

async function databaseLock(tx: Prisma.TransactionClient, guildId: string) {
  // Serializa votos e encerramento também no banco, sem manter transações durante chamadas ao Discord.
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${guildId}))`
}

export async function cinemaChannel(guild: Guild, channelId: string) {
  const channel = await guild.channels.fetch(channelId)
  if (!channel?.isTextBased() || !channel.isSendable() || channel.isThread())
    throw new Error("Configure um canal de texto acessível com /cinema setup.")
  const me = await guild.members.fetchMe()
  const permissions = channel.permissionsFor(me)

  if (
    !permissions?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.ReadMessageHistory,
    ])
  )
    throw new Error(
      "O bot precisa de Ver canal, Enviar mensagens, Inserir links e Ler histórico no canal do cinema.",
    )

  return channel
}

type CardMovie = {
  tmdbId: number
  title: string
  year: string
  overview: string
  runtime: number | null
  posterUrl: string | null
  trailerUrl: string | null
}

export function movieCard(movie: CardMovie) {
  const embed = new EmbedBuilder()
    .setColor(0x9b2035)
    .setTitle(`${movie.title} ${movie.year ? `(${movie.year})` : ""}`.slice(0, 256))
    .setURL(`https://www.themoviedb.org/movie/${movie.tmdbId}`)
    .setDescription(movie.overview || "Sinopse não disponível em português.")
    .addFields(
      { name: "Duração", value: movie.runtime ? `${movie.runtime} minutos` : "Não informada", inline: true },
      { name: "TMDB ID", value: String(movie.tmdbId), inline: true },
    )
    .setFooter({
      text: "Dados e imagens: TMDB. Este produto usa a API TMDB, mas não é endossado ou certificado pelo TMDB.",
    })
  if (movie.posterUrl) embed.setImage(movie.posterUrl)
  if (movie.trailerUrl)
    embed.addFields({ name: "Trailer", value: `[Assistir no YouTube](${movie.trailerUrl})` })
  return embed
}

export async function addCinemaMovie(guild: Guild, tmdbId: number) {
  const settings = await prisma.cinemaSettings.findUnique({ where: { guildId: guild.id } })
  if (!settings) throw new Error("Configure /cinema setup primeiro.")
  const existing = await prisma.cinemaMovie.findUnique({
    where: { guildId_tmdbId: { guildId: guild.id, tmdbId } },
  })
  if (!existing && (await prisma.cinemaMovie.count({ where: { guildId: guild.id } })) >= 10)
    throw new Error("A seleção aceita até 10 filmes. Remova um com Ver seleção em /cinema panel.")
  const movie = await movieDetails(tmdbId)
  await prisma.cinemaMovie.upsert({
    where: { guildId_tmdbId: { guildId: guild.id, tmdbId } },
    create: { guildId: guild.id, ...movie },
    update: movie,
  })
  return movie
}

export async function addCinemaMovies(guildId: string, tmdbIds: number[]) {
  const ids = [...new Set(tmdbIds)]
  if (!ids.length || ids.length > 10) throw new Error("Selecione de 1 a 10 filmes para adicionar.")
  if (!(await prisma.cinemaSettings.findUnique({ where: { guildId } })))
    throw new Error("Configure /cinema setup primeiro.")
  const details = await Promise.all(ids.map(movieDetails))
  const movies = [...new Map(details.map((movie) => [movie.tmdbId, movie])).values()]
  return prisma.$transaction(async (tx) => {
    await databaseLock(tx, guildId)
    const current = await tx.cinemaMovie.findMany({ where: { guildId }, select: { tmdbId: true } })
    const existing = new Set(current.map((movie) => movie.tmdbId))
    const additions = movies.filter((movie) => !existing.has(movie.tmdbId))

    if (current.length + additions.length > 10)
      throw new Error(
        "O lote ultrapassa o limite de 10 filmes. Selecione menos títulos ou libere espaço na seleção.",
      )

    if (additions.length)
      await tx.cinemaMovie.createMany({
        data: additions.map((movie) => ({ guildId, ...movie })),
        skipDuplicates: true,
      })

    return additions
  })
}

export async function removeCinemaMovies(guildId: string, ids: number[]) {
  return prisma.$transaction(async (tx) => {
    await databaseLock(tx, guildId)
    const result = await tx.cinemaMovie.deleteMany({ where: { guildId, tmdbId: { in: ids } } })
    return result.count
  })
}

export function cinemaSelectionKey(
  movies: CardMovie[],
  settings?: { channelId: string; voiceChannelId?: string | null },
  ticketId?: string,
) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        ticketId,
        settings: settings
          ? { channelId: settings.channelId, voiceChannelId: settings.voiceChannelId ?? null }
          : null,
        movies: [...movies]
          .sort((a, b) => a.tmdbId - b.tmdbId)
          .map(({ tmdbId, title, year, overview, runtime, posterUrl, trailerUrl }) => ({
            tmdbId,
            title,
            year,
            overview,
            runtime,
            posterUrl,
            trailerUrl,
          })),
      }),
    )
    .digest("hex")
    .slice(0, 12)
}

export async function cinemaBallot(db: Pick<Prisma.TransactionClient, "cinemaMovie" | "nemuShopOrder">, guildId: string) {
  const [selection, ticket] = await Promise.all([
    db.cinemaMovie.findMany({ where: { guildId }, orderBy: { title: "asc" } }),
    ticketForLineup(db, guildId),
  ])
  const movies = selection.map(({ id: _id, guildId: _guildId, ...movie }) => movie)
  if (ticket && !movies.some(({ tmdbId }) => tmdbId === ticket.movie.tmdbId)) {
    if (movies.length >= 10) throw new Error("Reserve uma das 10 vagas para o Ingresso Dourado. Remova um filme da seleção pelo painel.")
    movies.push(ticket.movie)
  }
  if (movies.length < 2) throw new Error("Selecione pelo menos dois filmes com /cinema search.")
  return { movies, ticket }
}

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
    await databaseLock(tx, guild.id)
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
    await databaseLock(tx, guildId)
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
    await databaseLock(tx, guildId)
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

export async function publishCinemaPoll(guild: Guild, pollId: string) {
  const poll = await prisma.cinemaPoll.findUniqueOrThrow({
    where: { id: pollId },
    include: { options: true, votes: { select: { optionId: true } } },
  })
  if (poll.guildId !== guild.id) throw new Error("Votação de outro servidor.")
  const channel = await cinemaChannel(guild, poll.channelId)
  const result = votingResult(
    poll.options.map((o) => o.id),
    poll.votes,
  )
  const winner = poll.options.find((o) => o.id === poll.winnerId)
  const session = `Sessão: <t:${Math.floor(poll.sessionAt.getTime() / 1000)}:F>${poll.voiceChannelId ? ` · <#${poll.voiceChannelId}>` : ""}`
  const open = poll.status === "OPEN"
  const status = open
    ? `🍿 **Qual filme merece a próxima sessão?**\nVotação até <t:${Math.floor(poll.endsAt.getTime() / 1000)}:F>. Confira os cartazes e escolha pelo menu abaixo. Seu voto é único, mas você pode mudar de ideia até o prazo.`
    : winner
      ? "🎬 **EM CARTAZ — Filme escolhido para nossa noite de cinema!**"
      : poll.status === "CANCELLED"
        ? "🚫 Votação cancelada."
        : poll.status === "TIE"
          ? "🍿 **A escolha ficou empatada!**\nA organização vai definir o filme da sessão. O resultado será atualizado aqui."
          : "🎞️ **A votação terminou sem votos.**\nA organização vai escolher o filme e atualizar o cartaz por aqui."
  const tally = open
    ? ""
    : `\n\n**Resultado**\n${poll.options.map((o) => `${o.title.slice(0, 80)} — ${result.counts.get(o.id)} voto(s)`).join("\n")}`
  const embeds = winner
    ? [movieCard(winner).spliceFields(1, 1)]
    : poll.options.map((o, index) =>
        movieCard({ ...o, title: o.title.slice(0, 100), overview: o.overview.slice(0, 150) })
          .spliceFields(1, 1)
          .setImage(null)
          .setThumbnail(o.posterUrl)
          .setFooter(
            index === 0
              ? {
                  text: "Dados e imagens: TMDB. Este produto usa a API TMDB, mas não é endossado ou certificado pelo TMDB.",
                }
              : null,
          ),
      )
  const components: (ActionRowBuilder<StringSelectMenuBuilder> | ActionRowBuilder<ButtonBuilder>)[] = open
    ? [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`cinema/vote/${poll.id}`)
            .setPlaceholder("Escolha seu filme")
            .addOptions(
              poll.options.map((o) => ({
                label: `${o.title} (${o.year || "sem ano"})`.slice(0, 100),
                value: o.id,
              })),
            ),
        ),
      ]
    : []
  components.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setCustomId("cinema/suggest")
        .setLabel("Sugerir para uma próxima sessão")
        .setStyle(ButtonStyle.Secondary),
    ),
  )
  const payload = {
    content: `${status}\n${session}${tally}`.slice(0, 2000),
    embeds,
    components,
    allowedMentions: { parse: [] as never[] },
  }
  let message = poll.messageId
    ? await channel.messages.fetch(poll.messageId).catch((error) => {
        if (error.code === 10008) return null
        throw error
      })
    : null

  if (message) await message.edit(payload)
  else {
    message = await channel.send({
      ...payload,
      nonce: poll.id.replaceAll("-", "").slice(0, 25),
      enforceNonce: true,
    })
    await prisma.cinemaPoll.update({ where: { id: poll.id }, data: { messageId: message.id } })
  }

  if (winner) {
    if (!message.pinned) await message.pin("Filme vencedor da votação")
    const settings = await prisma.cinemaSettings.findUnique({ where: { guildId: guild.id } })

    if (settings?.posterMessageId && settings.posterMessageId !== message.id) {
      // Só remove a fixação do cartaz anterior criado pelo bot.
      const previousPoll = await prisma.cinemaPoll.findFirst({
        where: { guildId: guild.id, messageId: settings.posterMessageId },
      })

      if (previousPoll) {
        const previousChannel = await guild.channels.fetch(previousPoll.channelId).catch((error) => {
          if (error.code === 10003) return null
          throw error
        })
        const previous = previousChannel?.isTextBased()
          ? await previousChannel.messages.fetch(settings.posterMessageId).catch((error) => {
              if (error.code === 10008) return null
              throw error
            })
          : null
        if (previous?.pinned) await previous.unpin("Novo filme em cartaz")
      }
    }

    await prisma.cinemaSettings.update({
      where: { guildId: guild.id },
      data: { posterMessageId: message.id },
    })
  }

  await prisma.cinemaPoll.update({ where: { id: poll.id }, data: { needsPublish: false } })
}

export async function latestCinemaPoll(guildId: string) {
  return prisma.cinemaPoll.findFirst({
    where: { guildId },
    orderBy: { createdAt: "desc" },
    include: { options: true, votes: { select: { optionId: true } } },
  })
}

export async function recoverCinemaPolls(client: Client) {
  try {
    const polls = await prisma.cinemaPoll.findMany({
      where: { OR: [{ status: "OPEN" }, { needsPublish: true }] },
      select: { id: true, guildId: true, status: true, endsAt: true, needsPublish: true },
      orderBy: { createdAt: "asc" },
      take: 100,
    })

    for (const poll of polls) {
      const guild = client.guilds.cache.get(poll.guildId)
      if (!guild) continue

      try {
        await withCinemaLock(guild.id, async () => {
          if (poll.status === "OPEN" && poll.endsAt <= new Date()) await finishCinemaPoll(guild.id, poll.id)
          const current = await prisma.cinemaPoll.findUniqueOrThrow({
            where: { id: poll.id },
            select: { needsPublish: true },
          })
          if (current.needsPublish) await publishCinemaPoll(guild, poll.id)
        })
      } catch (error) {
        console.error(`[Cinema] Falha na votação ${poll.id}:`, error)
      }
    }
  } catch (error) {
    console.error("[Cinema] Falha ao recuperar votações:", error)
  }
}

let started = false

export async function startCinemaJob(client: Client) {
  if (started) return
  started = true
  cron.schedule("* * * * *", () => recoverCinemaPolls(client), {
    noOverlap: true,
    timezone: "America/Sao_Paulo",
  })
  await recoverCinemaPolls(client)
}

export async function suggestCinemaMovie(guildId: string, userId: string, tmdbId: number, note: string) {
  if (!(await prisma.cinemaSettings.findUnique({ where: { guildId } }))) {
    throw new Error("O cinema ainda não foi configurado neste servidor. Fale com a organização.")
  }
  const movie = await movieDetails(tmdbId)
  return prisma.$transaction(async (tx) => {
    await databaseLock(tx, guildId)
    if (await tx.cinemaMovie.findUnique({ where: { guildId_tmdbId: { guildId, tmdbId } } })) {
      throw new Error("Esse filme já está na seleção da organização. Confira a próxima votação!")
    }
    const previous = await tx.cinemaSuggestion.findUnique({ where: { guildId_tmdbId: { guildId, tmdbId } } })

    if (previous)
      throw new Error(
        previous.status === "PENDING"
          ? "Esse filme já está na fila de sugestões. A organização ainda vai analisá-lo."
          : "Esse filme já foi analisado. Se quiser sugeri-lo novamente, fale com a organização.",
      )

    if ((await tx.cinemaSuggestion.count({ where: { guildId, status: "PENDING" } })) >= 50) {
      throw new Error("A fila está cheia por enquanto. Aguarde a organização analisar algumas sugestões.")
    }

    if ((await tx.cinemaSuggestion.count({ where: { guildId, userId, status: "PENDING" } })) >= 5) {
      throw new Error(
        "Você já tem cinco sugestões aguardando análise. Aguarde a organização antes de enviar outras.",
      )
    }

    return tx.cinemaSuggestion.create({
      data: { guildId, userId, note: note.trim().slice(0, 500), ...movie },
    })
  })
}

export async function reviewCinemaSuggestion(
  guildId: string,
  suggestionId: string,
  reviewerId: string,
  accept: boolean,
) {
  return prisma.$transaction(async (tx) => {
    await databaseLock(tx, guildId)
    const suggestion = await tx.cinemaSuggestion.findUnique({ where: { id: suggestionId } })
    if (!suggestion || suggestion.guildId !== guildId)
      throw new Error("Sugestão não encontrada neste servidor.")
    if (suggestion.status !== "PENDING")
      throw new Error("Essa sugestão já foi analisada. Atualize a fila para continuar.")

    if (accept) {
      const { tmdbId, title, year, overview, runtime, posterUrl, trailerUrl } = suggestion
      const movie = { tmdbId, title, year, overview, runtime, posterUrl, trailerUrl }
      const existing = await tx.cinemaMovie.findUnique({ where: { guildId_tmdbId: { guildId, tmdbId } } })
      if (!existing && (await tx.cinemaMovie.count({ where: { guildId } })) >= 10) {
        throw new Error("A seleção já tem dez filmes. Remova um antes de aceitar esta sugestão.")
      }
      await tx.cinemaMovie.upsert({
        where: { guildId_tmdbId: { guildId, tmdbId } },
        create: { guildId, ...movie },
        update: movie,
      })
    }

    return tx.cinemaSuggestion.update({
      where: { id: suggestion.id },
      data: {
        status: accept ? "ACCEPTED" : "REJECTED",
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
      },
    })
  })
}
