import { canManage } from "../../services/commandAccess.js"
import { createEvent } from "#base"
import { prisma } from "#database"
import { MessageFlags, PermissionFlagsBits, type InteractionEditReplyOptions, type Interaction } from "discord.js"
import {
  addCinemaMovie, castCinemaVote, cinemaChannel, finishCinemaPoll, latestCinemaPoll,
  movieCard, openCinemaPoll, publishCinemaPoll, reviewCinemaSuggestion, suggestCinemaMovie, withCinemaLock,
} from "../../services/cinema.js"
import {
  button, buttons, chooseView, cinemaPanel, cinemaSearchView, endConfirmation,
  openConfirmation, openModal, privateMentions, reviewView, searchModal,
  selectionView, suggestionNoteModal, suggestionsView,
} from "../../services/cinemaUI.js"
import { movieDetails } from "../../services/tmdb.js"

export async function handleCinemaInteraction(interaction: Interaction) {
    if ((!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) || !interaction.customId.startsWith("cinema/") || !interaction.guild) return
    const guild = interaction.guild
    const [, action, ...args] = interaction.customId.split("/")
    const isOrganizer = canManage(interaction, "cinema")
    const requireUser = (id: string) => { if (id !== interaction.user.id) throw new Error("Este controle pertence a outra pessoa. Abra seu próprio painel com /cinema panel ou /cinema suggest.") }
    const requireOrganizer = () => { if (!isOrganizer) throw new Error("Somente a equipe autorizada pode organizar a seleção e as votações.") }
    try {
      // Formulários precisam ser a primeira resposta à interação.
      if (action === "suggest" && interaction.isButton()) {
        await interaction.showModal(searchModal("suggest", interaction.user.id)); return
      }
      if (action === "manage" && interaction.isButton()) {
        requireUser(args[1]); requireOrganizer()
        if (args[0] === "search") { await interaction.showModal(searchModal("add", interaction.user.id)); return }
        if (args[0] === "open") { await interaction.showModal(openModal(interaction.user.id)); return }
      }
      if (action === "confirm" && interaction.isButton() && args[0] === "suggest") {
        requireUser(args[1])
        await interaction.showModal(suggestionNoteModal(interaction.user.id, args[2])); return
      }
      // Reutiliza as mensagens privadas para que menus e prévias não acumulem respostas.
      if (interaction.isMessageComponent() && interaction.message.flags.has(MessageFlags.Ephemeral)) await interaction.deferUpdate()
      else await interaction.deferReply({ flags: ["Ephemeral"] })
      const respond = async (payload: string | InteractionEditReplyOptions) => {
        await interaction.editReply(typeof payload === "string"
          ? { content: payload, embeds: [], components: [], allowedMentions: privateMentions }
          : { content: "", embeds: [], components: [], allowedMentions: privateMentions, ...payload })
      }
      if (action === "vote" && interaction.isStringSelectMenu()) {
        if (interaction.user.bot) throw new Error("Apenas membros podem votar.")
        const poll = await prisma.cinemaPoll.findUnique({ where: { id: args[0] }, select: { channelId: true, guildId: true } })
        if (!poll || poll.guildId !== guild.id) throw new Error("Essa votação não pertence a este servidor.")
        const channel = await cinemaChannel(guild, poll.channelId)
        const member = await guild.members.fetch(interaction.user.id)
        if (!channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel)) throw new Error("Você precisa ter acesso ao canal para participar dessa votação.")
        await castCinemaVote(guild.id, args[0], interaction.user.id, interaction.values[0])
        await respond("🎟️ **Seu voto foi registrado!**\nSe mudar de ideia, escolha outro filme no mesmo menu antes do prazo. Apenas a última escolha conta.")
        return
      }
      await withCinemaLock(guild.id, async () => {
        if (action === "search" && interaction.isModalSubmit()) {
          const [mode, userId] = args
          requireUser(userId)
          if (mode !== "add" && mode !== "suggest") throw new Error("Busca inválida. Abra o formulário novamente.")
          if (mode === "add") requireOrganizer()
          if (!await prisma.cinemaSettings.findUnique({ where: { guildId: guild.id } })) throw new Error("O cinema ainda não foi configurado. Peça à organização para usar /cinema setup.")
          await respond(await cinemaSearchView(interaction.fields.getTextInputValue("query"), mode, userId))
        } else if (action === "pick" && interaction.isStringSelectMenu()) {
          const [mode, userId] = args
          requireUser(userId)
          if (mode !== "add" && mode !== "suggest") throw new Error("Seleção inválida.")
          if (mode === "add") requireOrganizer()
          const movie = await movieDetails(Number(interaction.values[0]))
          await respond({ content: mode === "add" ? "🎞️ **É este o filme?**\nConfira o cartaz e confirme para incluir na seleção privada." : "💌 **É esta a sua indicação?**\nConfira o filme e avance para enviar à organização. A indicação só entra na seleção se for aceita.",
            embeds: [movieCard(movie)], components: [buttons(button(`cinema/confirm/${mode}/${userId}/${movie.tmdbId}`, mode === "add" ? "Adicionar à seleção" : "Indicar este filme"))] })
        } else if ((action === "confirm" && args[0] === "add" && interaction.isButton()) || (action === "add" && interaction.isStringSelectMenu())) {
          const userId = action === "add" ? args[0] : args[1]
          requireUser(userId); requireOrganizer()
          const tmdbId = Number(action === "add" && interaction.isStringSelectMenu() ? interaction.values[0] : args[2])
          const movie = await addCinemaMovie(guild, tmdbId)
          await respond({ content: "🎞️ **Filme incluído na seleção privada.**\nNada foi publicado no canal. Ele estará entre as opções da próxima votação que você abrir.", embeds: [movieCard(movie)], components: [buttons(button(`cinema/manage/selection/${userId}`, "Ver seleção"), button(`cinema/manage/search/${userId}`, "Buscar outro filme"))] })
        } else if (action === "submit" && interaction.isModalSubmit()) {
          requireUser(args[0])
          const suggestion = await suggestCinemaMovie(guild.id, interaction.user.id, Number(args[1]), interaction.fields.getTextInputValue("note"))
          await respond({ content: "💌 **Sua indicação chegou aos bastidores!**\nA organização vai avaliá-la para uma próxima sessão. Você pode acompanhar a resposta em /cinema suggestions. Nada foi publicado no canal.", embeds: [movieCard(suggestion)] })
        } else if (action === "queue" && interaction.isButton()) {
          requireUser(args[0])
          await respond(await suggestionsView(guild.id, interaction.user.id, isOrganizer, Number(args[1])))
        } else if (action === "review" && interaction.isStringSelectMenu()) {
          requireUser(args[0]); requireOrganizer()
          await respond(await reviewView(guild.id, interaction.values[0], interaction.user.id))
        } else if (action === "decision" && interaction.isButton()) {
          requireUser(args[0]); requireOrganizer()
          if (!["accept", "reject"].includes(args[2])) throw new Error("Decisão inválida.")
          await reviewCinemaSuggestion(guild.id, args[1], interaction.user.id, args[2] === "accept")
          await respond({ content: args[2] === "accept" ? "✅ **Indicação aceita na seleção privada.**\nEla poderá entrar na próxima votação. Os participantes da votação atual não mudam." : "Indicação analisada e marcada como não selecionada. O membro pode acompanhar essa resposta em /cinema suggestions.", components: [buttons(button(`cinema/queue/${interaction.user.id}/0`, "Continuar analisando"))] })
        } else if (action === "selection" && interaction.isStringSelectMenu()) {
          requireUser(args[0]); requireOrganizer()
          const movie = await prisma.cinemaMovie.findUnique({ where: { guildId_tmdbId: { guildId: guild.id, tmdbId: Number(interaction.values[0]) } } })
          if (!movie) throw new Error("Esse filme já saiu da seleção. Atualize a lista para continuar.")
          await respond({ content: "🎞️ **Prévia da seleção**\nEsta mensagem só aparece para você. Remover o filme afeta apenas votações futuras.", embeds: [movieCard(movie)], components: [buttons(button(`cinema/remove/${interaction.user.id}/${movie.tmdbId}`, "Remover da seleção"), button(`cinema/manage/selection/${interaction.user.id}`, "Voltar à seleção"))] })
        } else if (action === "remove" && interaction.isButton()) {
          requireUser(args[0]); requireOrganizer()
          await prisma.cinemaMovie.deleteMany({ where: { guildId: guild.id, tmdbId: Number(args[1]) } })
          await respond(await selectionView(guild.id, interaction.user.id))
        } else if (action === "open" && interaction.isModalSubmit()) {
          requireUser(args[0]); requireOrganizer()
          await respond(await openConfirmation(guild.id, interaction.user.id, interaction.fields.getTextInputValue("duration"), interaction.fields.fields.has("session")
            ? interaction.fields.getTextInputValue("session")
            : `${interaction.fields.getTextInputValue("session_date").trim()} ${interaction.fields.getTextInputValue("session_time").trim()}`))
        } else if (action === "publish" && interaction.isButton()) {
          requireUser(args[0]); requireOrganizer()
          if (!Number.isFinite(Number(args[4])) || Number(args[4]) < Date.now()) throw new Error("Esta prévia expirou. Prepare a votação novamente pelo painel.")
          const session = new Date(Number(args[2]))
          if (!Number.isFinite(session.getTime())) throw new Error("Data inválida. Prepare a votação novamente.")
          const poll = await openCinemaPoll(guild, Number(args[1]), session, args[3])
          await publishCinemaPoll(guild, poll.id)
          await respond("🍿 **As cortinas estão abertas!**\nA votação foi publicada no cinema. Os membros já podem escolher o filme pelo menu e indicar títulos para sessões futuras pelo botão do cartaz.")
        } else if (action === "end" && interaction.isButton()) {
          requireUser(args[0]); requireOrganizer()
          if (!["close", "cancel"].includes(args[2])) throw new Error("Ação inválida.")
          const latest = await latestCinemaPoll(guild.id)
          if (latest?.id !== args[1]) throw new Error("A votação mudou. Abra o painel novamente antes de confirmar.")
          const result = await finishCinemaPoll(guild.id, args[1], undefined, args[2] === "cancel")
          await publishCinemaPoll(guild, args[1])
          await respond(result.status === "TIE" || result.status === "NO_VOTES" ? await chooseView(guild.id, interaction.user.id) : "Cartaz atualizado. A votação foi encerrada.")
        } else if (action === "choose" && interaction.isStringSelectMenu()) {
          requireUser(args[0]); requireOrganizer()
          const latest = await latestCinemaPoll(guild.id)
          if (latest?.id !== args[1]) throw new Error("Esta votação não é mais a atual. Abra o painel novamente.")
          await finishCinemaPoll(guild.id, args[1], Number(interaction.values[0]))
          await publishCinemaPoll(guild, args[1])
          await respond("🎬 **O filme da sessão foi escolhido!**\nO cartaz do vencedor já está fixado no cinema.")
        } else if (action === "manage" && interaction.isButton()) {
          requireUser(args[1]); requireOrganizer()
          switch (args[0]) {
            case "selection": await respond(await selectionView(guild.id, interaction.user.id)); break
            case "status": await respond(await cinemaPanel(guild.id, interaction.user.id)); break
            case "choose": await respond(await chooseView(guild.id, interaction.user.id)); break
            case "close": case "cancel": await respond(await endConfirmation(guild.id, interaction.user.id, args[0])); break
            case "sync": {
              const poll = await latestCinemaPoll(guild.id)
              if (!poll) throw new Error("Nenhuma votação publicada ainda. Prepare a primeira pelo painel.")
              await publishCinemaPoll(guild, poll.id)
              await respond("Cartaz sincronizado. A situação atual também aparece em /cinema panel.")
              break
            }
            default: throw new Error("Controle inválido. Abra /cinema panel para continuar.")
          }
        } else throw new Error("Este controle não está mais disponível. Abra o painel novamente.")
      })
    } catch (error) {
      console.error("[Cinema] Controle falhou:", error)
      const payload = { content: error instanceof Error && !("code" in error) ? error.message : "Não foi possível concluir agora. Tente novamente; se o cartaz público não atualizou, a organização pode usar Reenviar cartaz em /cinema panel.", allowedMentions: privateMentions }
      if (interaction.deferred || interaction.replied) await interaction.editReply({ ...payload, components: [], embeds: [] })
      else await interaction.reply({ ...payload, flags: ["Ephemeral"] })
    }
}

export default createEvent({ name: "cinemaControls", event: "interactionCreate", run: handleCinemaInteraction })
