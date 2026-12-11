import { createCommand } from "#base"
import { prisma } from "#database"
import {
  ApplicationCommandOptionType as Option, ChannelType, PermissionFlagsBits,
  type ChatInputCommandInteraction, type Guild,
} from "discord.js"
import { addCinemaMovie, cinemaChannel, latestCinemaPoll, movieCard, publishCinemaPoll, withCinemaLock } from "../../services/cinema.js"
import {
  chooseView, cinemaPanel, cinemaSearchView, endConfirmation, openModal, privateMentions,
  searchModal, selectionView, suggestionsView,
} from "../../services/cinemaUI.js"

// O grupo é visível aos membros para que possam indicar filmes; cada ação administrativa revalida permissões.
const command = createCommand({ name: "cinema", description: "Participar e organizar as noites de cinema", dmPermission: false })
const organizer = (interaction: ChatInputCommandInteraction) => !!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)
async function execute(interaction: ChatInputCommandInteraction, run: (guild: Guild) => Promise<void>, admin = true) {
  if (!interaction.guild || admin && !organizer(interaction)) {
    await interaction.reply({ content: "A organização do cinema exige a permissão Gerenciar servidor. Para indicar um filme, use /cinema suggest.", flags: ["Ephemeral"] })
    return
  }
  await interaction.deferReply({ flags: ["Ephemeral"] })
  try { await withCinemaLock(interaction.guild.id, () => run(interaction.guild!)) }
  catch (error) {
    console.error("[Cinema] Comando falhou:", error)
    await interaction.editReply({ content: error instanceof Error && !("code" in error) ? error.message : "Não foi possível concluir agora. Confira os canais e as permissões do bot e tente novamente.", allowedMentions: privateMentions })
  }
}
async function showSearch(interaction: ChatInputCommandInteraction, mode: "add" | "suggest") {
  if (!interaction.guild || mode === "add" && !organizer(interaction)) {
    await interaction.reply({ content: "Somente a organização pode editar a seleção. Envie sua indicação com /cinema suggest.", flags: ["Ephemeral"] })
    return
  }
  await interaction.showModal(searchModal(mode, interaction.user.id))
}
command.subcommand({
  name: "panel", description: "Abrir o painel privado de organização do cinema",
  async run(interaction) { await execute(interaction, async guild => { await interaction.editReply(await cinemaPanel(guild.id, interaction.user.id)) }) },
})
command.subcommand({
  name: "setup", description: "Definir o canal público e a sala de voz do cinema",
  options: [
    { name: "channel", description: "Canal de texto para a votação e o filme em cartaz", type: Option.Channel, channelTypes: [ChannelType.GuildText], required: true },
    { name: "voice", description: "Sala de voz para a sessão", type: Option.Channel, channelTypes: [ChannelType.GuildVoice] },
  ],
  async run(interaction) {
    await execute(interaction, async guild => {
      if (await prisma.cinemaPoll.findFirst({ where: { guildId: guild.id, OR: [{ status: { in: ["OPEN", "TIE", "NO_VOTES"] } }, { needsPublish: true }] } })) {
        throw new Error("Finalize ou cancele a votação atual antes de alterar os canais. Se uma publicação falhou, sincronize o cartaz primeiro.")
      }
      const channelId = interaction.options.getChannel("channel", true).id
      await cinemaChannel(guild, channelId)
      const voiceChannelId = interaction.options.getChannel("voice")?.id ?? null
      await prisma.cinemaSettings.upsert({ where: { guildId: guild.id }, create: { guildId: guild.id, channelId, voiceChannelId }, update: { channelId, voiceChannelId } })
      await interaction.editReply({ content: "🎬 **O cinema está pronto para os preparativos!**\nAbra /cinema panel para montar a seleção em particular. Os membros podem indicar filmes com /cinema suggest. Só a votação e o resultado aparecem no canal público.", allowedMentions: privateMentions })
    })
  },
})
command.subcommand({
  name: "search", description: "Buscar um filme para conferir e adicionar à seleção privada",
  options: [{ name: "query", description: "Título do filme; deixe vazio para abrir o formulário", type: Option.String, maxLength: 100 }],
  async run(interaction) {
    const query = interaction.options.getString("query")
    if (!query) { await showSearch(interaction, "add"); return }
    await execute(interaction, async () => { await interaction.editReply(await cinemaSearchView(query, "add", interaction.user.id)) })
  },
})
command.subcommand({
  name: "suggest", description: "Indicar um filme para a organização avaliar em particular",
  async run(interaction) { await showSearch(interaction, "suggest") },
})
command.subcommand({
  name: "suggestions", description: "Acompanhar suas indicações ou analisar a fila como organizador",
  async run(interaction) { await execute(interaction, async guild => { await interaction.editReply(await suggestionsView(guild.id, interaction.user.id, organizer(interaction))) }, false) },
})
const movieOption = { name: "movie_id", description: "ID do filme no TMDB", type: Option.Integer, required: true, minValue: 1 } as const
command.subcommand({
  name: "add", description: "Adicionar pelo ID do TMDB, sem publicar nada no cinema", options: [movieOption],
  async run(interaction) {
    await execute(interaction, async guild => {
      const movie = await addCinemaMovie(guild, interaction.options.getInteger("movie_id", true))
      await interaction.editReply({ content: "🎞️ **Filme incluído na seleção privada.**\nEle entrará na próxima votação que você abrir. Votações já publicadas não mudam.", embeds: [movieCard(movie)], allowedMentions: privateMentions })
    })
  },
})
command.subcommand({
  name: "list", description: "Conferir os filmes da seleção em uma lista privada",
  async run(interaction) { await execute(interaction, async guild => { await interaction.editReply(await selectionView(guild.id, interaction.user.id)) }) },
})
command.subcommand({
  name: "remove", description: "Remover da seleção futura sem alterar a votação atual", options: [movieOption],
  async run(interaction) {
    await execute(interaction, async guild => {
      const result = await prisma.cinemaMovie.deleteMany({ where: { guildId: guild.id, tmdbId: interaction.options.getInteger("movie_id", true) } })
      await interaction.editReply(result.count ? "Filme removido da seleção. As opções de votações já abertas foram preservadas." : "Esse filme não está na seleção. Confira /cinema list.")
    })
  },
})
command.subcommand({
  name: "open", description: "Preparar os horários e revisar a votação antes de publicar",
  async run(interaction) {
    if (!interaction.guild || !organizer(interaction)) {
      await interaction.reply({ content: "Somente quem tem Gerenciar servidor pode abrir uma votação.", flags: ["Ephemeral"] }); return
    }
    await interaction.showModal(openModal(interaction.user.id))
  },
})
for (const action of ["close", "cancel"] as const) {
  command.subcommand({
    name: action, description: action === "close" ? "Revisar e confirmar o encerramento antecipado" : "Revisar e confirmar o cancelamento da votação",
    async run(interaction) { await execute(interaction, async guild => { await interaction.editReply(await endConfirmation(guild.id, interaction.user.id, action)) }) },
  })
}
command.subcommand({
  name: "choose", description: "Escolher pelo menu em caso de empate ou ausência de votos",
  async run(interaction) { await execute(interaction, async guild => { await interaction.editReply(await chooseView(guild.id, interaction.user.id)) }) },
})
command.subcommand({
  name: "status", description: "Ver a situação do cinema em particular, sem publicar mensagens",
  async run(interaction) { await execute(interaction, async guild => { await interaction.editReply(await cinemaPanel(guild.id, interaction.user.id)) }) },
})
command.subcommand({
  name: "sync", description: "Repetir a atualização do cartaz público se uma publicação falhou",
  async run(interaction) {
    await execute(interaction, async guild => {
      const poll = await latestCinemaPoll(guild.id)
      if (!poll) throw new Error("Nenhuma votação foi publicada ainda. Prepare a primeira pelo painel.")
      await publishCinemaPoll(guild, poll.id)
      await interaction.editReply("Cartaz sincronizado no canal do cinema.")
    })
  },
})
