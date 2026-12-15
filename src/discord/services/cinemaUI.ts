import { button, buttons } from "../components/buttons.js"
export { button, buttons } from "../components/buttons.js"
import { formatDuration, parseDuration } from "../../lib/duration.js"
import { prisma } from "#database"
import {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder,
  StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from "discord.js"
import { cinemaSelectionKey, latestCinemaPoll, movieCard } from "./cinema.js"
import { movieDetails, searchMovies } from "./tmdb.js"
import { parseCinemaSession, votingResult } from "./cinemaRules.js"

export const privateMentions = { parse: [] as never[] }
export function searchModal(mode: "add" | "suggest", userId: string) {
  return new ModalBuilder().setCustomId(`cinema/search/${mode}/${userId}`)
    .setTitle(mode === "add" ? "Buscar para a seleção" : "Qual filme você indica?")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(
      new TextInputBuilder().setCustomId("query").setLabel(mode === "add" ? "Título ou #ID do TMDB" : "Nome do filme").setPlaceholder(mode === "add" ? "Ex.: Interestelar ou #157336" : "Ex.: Interestelar").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100),
    ))
}
export function openModal(userId: string) {
  return new ModalBuilder().setCustomId(`cinema/open/${userId}`).setTitle("Preparar a votação")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("duration").setLabel("Duração da votação (até 7 dias)").setPlaceholder("Ex.: 2h 30min ou 1 dia").setValue("1 dia").setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("session_date").setLabel("Data da sessão (DD/MM/AAAA)").setPlaceholder("Ex.: 20/01/2027").setStyle(TextInputStyle.Short).setRequired(true)),
      new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("session_time").setLabel("Horário da sessão (São Paulo)").setPlaceholder("Ex.: 20:30").setStyle(TextInputStyle.Short).setRequired(true)),
    )
}
export function suggestionNoteModal(userId: string, movieId: string) {
  return new ModalBuilder().setCustomId(`cinema/submit/${userId}/${movieId}`).setTitle("Enviar sua indicação")
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("note").setLabel("Por que vale uma sessão? (opcional)").setPlaceholder("Sem spoilers! Conte o que torna esse filme especial.").setStyle(TextInputStyle.Paragraph).setMaxLength(500).setRequired(false)))
}
export async function cinemaSearchView(query: string, mode: "add" | "suggest", userId: string) {
  if (mode === "add" && /^#\d+$/.test(query.trim())) {
    const movie = await movieDetails(Number(query.trim().slice(1)))
    return { embeds: [movieCard(movie)], components: [buttons(button(`cinema/confirm/add/${userId}/${movie.tmdbId}`, "Adicionar à seleção", ButtonStyle.Primary))], allowedMentions: privateMentions }
  }
  const movies = await searchMovies(query.trim())
  if (!movies.length) throw new Error("Não encontramos esse título. Tente o nome original ou uma parte do nome.")
  return {
    content: "🔎 **Encontramos estes filmes**\nEscolha a versão correta para conferir o cartaz. Nada será publicado no canal nesta etapa.",
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`cinema/pick/${mode}/${userId}`).setPlaceholder("Escolha o filme e confira o ano").addOptions(movies.map(movie => ({ label: `${movie.title} (${movie.release_date.slice(0,4) || "sem ano"})`.slice(0,100), value: String(movie.id) }))))],
    allowedMentions: privateMentions,
  }
}
export async function cinemaPanel(guildId: string, userId: string) {
  const [settings, count, pending, poll] = await Promise.all([
    prisma.cinemaSettings.findUnique({ where: { guildId } }),
    prisma.cinemaMovie.count({ where: { guildId } }),
    prisma.cinemaSuggestion.count({ where: { guildId, status: "PENDING" } }),
    latestCinemaPoll(guildId),
  ])
  const labels: Record<string,string> = { OPEN: "Votação aberta", TIE: "Aguardando desempate", NO_VOTES: "Aguardando sua escolha", CLOSED: "Filme escolhido", CANCELLED: "Votação cancelada" }
  const embed = new EmbedBuilder().setColor(0x9b2035).setTitle("🎬 Bastidores do cinema")
    .setDescription("Prepare a seleção e analise as indicações por aqui. O público só acompanha a votação e o resultado no canal do cinema.")
    .addFields(
      { name: "Onde acontece", value: settings ? `<#${settings.channelId}>${settings.voiceChannelId ? ` · <#${settings.voiceChannelId}>` : ""}` : "Configure os canais com /cinema setup." },
      { name: "Seleção", value: `${count}/10 filmes`, inline: true },
      { name: "Indicações", value: `${pending} aguardando análise`, inline: true },
      { name: "Última votação", value: poll ? `${labels[poll.status]} · sessão <t:${Math.floor(poll.sessionAt.getTime()/1000)}:F>` : "Nenhuma votação preparada ainda." },
    )
  const rows = []
  if (settings) {
    rows.push(buttons(button(`cinema/manage/search/${userId}`, "Buscar filme", count < 2 ? ButtonStyle.Primary : ButtonStyle.Secondary),
      button(`cinema/manage/selection/${userId}`, "Ver seleção"), button(`cinema/queue/${userId}/0`, "Analisar indicações")))
  }
  const actions = []
  const unresolved = poll && ["OPEN", "TIE", "NO_VOTES"].includes(poll.status)
  if (settings && count >= 2 && !unresolved && !poll?.needsPublish) actions.push(button(`cinema/manage/open/${userId}`, "Preparar votação", ButtonStyle.Primary))
  if (poll?.status === "OPEN") actions.push(button(`cinema/manage/close/${userId}`, "Encerrar votação"))
  if (poll?.status === "TIE" || poll?.status === "NO_VOTES") actions.push(button(`cinema/manage/choose/${userId}`, "Escolher vencedor", ButtonStyle.Primary))
  if (unresolved) actions.push(button(`cinema/manage/cancel/${userId}`, "Cancelar votação", ButtonStyle.Danger))
  if (poll?.needsPublish) actions.push(button(`cinema/manage/sync/${userId}`, "Reenviar cartaz"))
  if (actions.length) rows.push(buttons(...actions))
  return { embeds: [embed], components: rows, allowedMentions: privateMentions }
}
export async function selectionView(guildId: string, userId: string) {
  const movies = await prisma.cinemaMovie.findMany({ where: { guildId }, orderBy: { title: "asc" } })
  const components = []
  if (movies.length) {
    const menu = new StringSelectMenuBuilder().setCustomId(`cinema/selection/${userId}`)
      .setPlaceholder("Conferir um filme da seleção")
      .addOptions(movies.map(movie => ({ label: `${movie.title} (${movie.year || "sem ano"})`.slice(0,100), value: String(movie.tmdbId) })))
    components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu))
  }
  components.push(buttons(button(`cinema/manage/search/${userId}`, "Buscar filme"), button(`cinema/manage/status/${userId}`, "Voltar ao painel")))
  return {
    content: movies.length ? `🎞️ **Sua seleção · ${movies.length}/10 filmes**\nEscolha um filme para ver o cartaz ou removê-lo. Só os filmes desta lista entram na próxima votação; a lista permanece privada até você publicar.\n\n${movies.map(movie => `• ${movie.title.slice(0,100)} (${movie.year || "sem ano"})`).join("\n")}` : "🎞️ **A seleção está vazia**\nBusque um filme ou aceite uma indicação dos membros para começar.",
    components,
    allowedMentions: privateMentions,
  }
}
export async function openConfirmation(guildId: string, userId: string, rawDuration: string, rawSession: string) {
  const seconds = parseDuration(rawDuration, 60)
  const duration = (seconds ?? 0) / 60
  if (!Number.isInteger(duration) || duration < 1 || duration > 10080) throw new Error("Use uma duração de 1 minuto a 7 dias, por exemplo 2h 30min ou 1 dia.")
  const session = parseCinemaSession(rawSession.trim())
  if (session.getTime() <= Date.now() + duration * 60000) throw new Error("A sessão precisa acontecer depois do fim da votação. Abra o formulário e ajuste os horários.")
  const [settings, movies] = await Promise.all([prisma.cinemaSettings.findUnique({ where: { guildId } }), prisma.cinemaMovie.findMany({ where: { guildId }, orderBy: { title: "asc" } })])
  if (!settings) throw new Error("Configure os canais com /cinema setup antes de abrir a votação.")
  if (movies.length < 2) throw new Error("Adicione pelo menos dois filmes à seleção antes de abrir a votação.")
  const id = `cinema/publish/${userId}/${duration}/${session.getTime()}/${cinemaSelectionKey(movies, settings)}/${Date.now() + 600000}`
  return {
    content: `🍿 **Tudo pronto para abrir as cortinas?**\nA votação será publicada em <#${settings.channelId}>.\nPrazo: **${formatDuration(duration * 60)} a partir da confirmação**.\nSessão: <t:${Math.floor(session.getTime()/1000)}:F>.\n\n**Filmes na votação**\n${movies.map(movie => `• ${movie.title.slice(0,100)} (${movie.year || "sem ano"})`).join("\n")}\n\nConfira os dados e confirme abaixo. Esta prévia expira em 10 minutos.`,
    components: [buttons(button(id, "Publicar votação", ButtonStyle.Success))], allowedMentions: privateMentions,
  }
}
export async function suggestionsView(guildId: string, userId: string, organizer: boolean, page = 0) {
  const safePage = Math.max(0, Math.min(100, Number.isInteger(page) ? page : 0))
  const where = organizer ? { guildId, status: "PENDING" } : { guildId, userId }
  const [items, total] = await Promise.all([
    prisma.cinemaSuggestion.findMany({ where, orderBy: { createdAt: "asc" }, skip: safePage * 10, take: 10 }),
    prisma.cinemaSuggestion.count({ where }),
  ])
  const labels: Record<string,string> = { PENDING: "Aguardando análise", ACCEPTED: "Aceita na seleção", REJECTED: "Não selecionada" }
  const components: (ActionRowBuilder<StringSelectMenuBuilder> | ActionRowBuilder<ButtonBuilder>)[] = []
  if (organizer && items.length) components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`cinema/review/${userId}/${safePage}`).setPlaceholder("Escolha uma indicação para analisar").addOptions(items.map(item => ({ label: `${item.title} (${item.year || "sem ano"})`.slice(0,100), value: item.id })))))
  const navigation = []
  if (safePage > 0) navigation.push(button(`cinema/queue/${userId}/${safePage - 1}`, "Anterior"))
  if ((safePage + 1) * 10 < total) navigation.push(button(`cinema/queue/${userId}/${safePage + 1}`, "Próxima"))
  if (organizer) navigation.push(button(`cinema/manage/status/${userId}`, "Voltar ao painel"))
  if (navigation.length) components.push(buttons(...navigation))
  return {
    content: `${organizer ? "📬 **Indicações para analisar**" : "💌 **Suas indicações**"}\n${organizer ? "Aceitar inclui o filme na seleção privada; não o coloca em uma votação já aberta." : "A organização escolhe quais filmes entram na seleção. Uma indicação não garante participação na próxima votação."}\n\n${items.map(item => `• ${item.title.slice(0,100)} (${item.year || "sem ano"})${organizer ? "" : ` — ${labels[item.status]}`}`).join("\n") || "Nenhuma indicação por aqui ainda."}\n\nPágina ${safePage + 1} · ${total} indicação(ões)`,
    components, allowedMentions: privateMentions,
  }
}
export async function reviewView(guildId: string, suggestionId: string, userId: string) {
  const item = await prisma.cinemaSuggestion.findUnique({ where: { id: suggestionId } })
  if (!item || item.guildId !== guildId || item.status !== "PENDING") throw new Error("Essa indicação não está mais na fila. Atualize a lista para continuar.")
  return {
    content: `📬 Indicada por <@${item.userId}>\n${item.note ? `**Por que assistir?**\n${item.note}` : "O membro enviou a indicação sem comentário."}`,
    embeds: [movieCard(item)],
    components: [buttons(button(`cinema/decision/${userId}/${item.id}/accept`, "Aceitar na seleção", ButtonStyle.Success), button(`cinema/decision/${userId}/${item.id}/reject`, "Não selecionar", ButtonStyle.Secondary), button(`cinema/manage/status/${userId}`, "Voltar ao painel"))], allowedMentions: privateMentions,
  }
}
export async function endConfirmation(guildId: string, userId: string, action: "close" | "cancel") {
  const poll = await latestCinemaPoll(guildId)
  if (!poll || !["OPEN", "TIE", "NO_VOTES"].includes(poll.status)) throw new Error("Não há votação pendente para essa ação.")
  return {
    content: action === "close" ? "**Encerrar a votação agora?**\nOs votos serão apurados e o resultado será publicado no cinema. Em caso de empate ou ausência de votos, você poderá escolher o filme depois." : "**Cancelar esta votação?**\nNinguém poderá votar nela novamente. O cartaz vencedor anterior continua em destaque.",
    components: [buttons(button(`cinema/end/${userId}/${poll.id}/${action}`, action === "close" ? "Encerrar e apurar" : "Confirmar cancelamento", ButtonStyle.Danger))], allowedMentions: privateMentions,
  }
}
export async function chooseView(guildId: string, userId: string) {
  const poll = await latestCinemaPoll(guildId)
  if (!poll || !["TIE", "NO_VOTES"].includes(poll.status)) throw new Error("A escolha manual só está disponível após um empate ou uma votação sem votos.")
  const result = votingResult(poll.options.map(option => option.id), poll.votes)
  const candidates = poll.status === "TIE" ? poll.options.filter(option => result.leaders.includes(option.id)) : poll.options
  return {
    content: "🎬 **Escolha o filme da sessão**\nAo confirmar pelo menu, o cartaz do vencedor será publicado e fixado no cinema.",
    components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`cinema/choose/${userId}/${poll.id}`).setPlaceholder("Escolher o filme vencedor").addOptions(candidates.map(option => ({ label: `${option.title} (${option.year || "sem ano"})`.slice(0,100), value: String(option.tmdbId) }))))], allowedMentions: privateMentions,
  }
}
