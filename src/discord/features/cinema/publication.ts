import { saoPaulo } from "@lib/saoPauloCalendar.js"
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type Client, type Guild, StringSelectMenuBuilder } from "discord.js"
import cron from "node-cron"
import { prisma } from "#database"
import { cinemaChannel } from "./channel.js"
import { votingResult } from "./cinemaRules.js"
import { withCinemaLock } from "./locks.js"
import { finishCinemaPoll } from "./polls.js"
import { movieCard } from "./ui/movieCard.js"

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
    timezone: saoPaulo,
  })
  await recoverCinemaPolls(client)
}
