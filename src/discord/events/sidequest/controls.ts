import { acceptSidequest, currentSidequest, SidequestError, sidequestRanking } from "@features/sidequest/sidequest.js"
import { trackParticipant } from "@features/sidequest/sidequestPresence.js"
import { missionDate, sidequestCalendar } from "@features/sidequest/catalog.js"
import { boardCard, calendarCard, rankingCard } from "@features/sidequest/sidequestUI.js"
import { type Interaction, MessageFlags, PermissionFlagsBits } from "discord.js"
import { createEvent } from "#base"
import { prisma } from "#database"

export async function handleSidequestControls(interaction: Interaction) {
  if (!interaction.isButton() || !interaction.guild) return
  const [prefix, action, argument, slot, revision] = interaction.customId.split("/")
  if (prefix !== "sidequest") return
  const guild = interaction.guild
  const userId = interaction.user.id

  if (action === "calendar") {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({ content: "Apenas administradores podem consultar o calendário completo.", flags: MessageFlags.Ephemeral })
      return
    }
    const range = /^\d{4}$/.test(argument) ? Number(argument) : argument
    const page = Number(slot)
    try {
      missionDate(typeof range === "number" ? `${range}-01-01` : range)
      if (!Number.isInteger(page)) throw new SidequestError("Página inválida.")
    } catch {
      await interaction.reply({ content: "Abra novamente /sidequest-admin calendar.", flags: MessageFlags.Ephemeral })
      return
    }
    await interaction.deferUpdate()
    await interaction.editReply(calendarCard(await sidequestCalendar(guild.id, range, page)))
    return
  }

  if (action === "rank" && (argument === "month" || argument === "year")) {
    await interaction.deferReply()
    const now = new Date()
    await interaction.editReply(rankingCard(argument, await sidequestRanking(guild.id, argument, now), now))
    return
  }
  if (action !== "current" && action !== "accept") return

  const updating = interaction.message.flags.has(MessageFlags.Ephemeral)
  if (updating) await interaction.deferUpdate()
  else await interaction.deferReply({ flags: MessageFlags.Ephemeral })
  try {
    const board = action === "accept"
      ? await acceptSidequest(guild.id, argument, userId, Number(slot), Number(revision ?? 0))
      : await currentSidequest(guild.id)
    if (!board) throw new SidequestError("Ainda não há pedidos nesta semana. Veja o próximo quadro com /sidequest.")
    if (action === "accept") trackParticipant(guild, userId)
    const progress = await prisma.sidequestProgress.findMany({ where: { boardId: board.id, userId } })
    await interaction.editReply(boardCard(board, progress))
  } catch (error) {
    if (!(error instanceof SidequestError)) console.error("[Sidequest] Falha no painel", guild.id, error)
    const content = error instanceof SidequestError ? error.message : "Não foi possível carregar as missões agora. Tente novamente em instantes."
    if (updating) await interaction.followUp({ content, flags: MessageFlags.Ephemeral })
    else await interaction.editReply(content)
  }
}

export default createEvent({
  name: "sidequestControls",
  event: "interactionCreate",
  run: handleSidequestControls,
})
