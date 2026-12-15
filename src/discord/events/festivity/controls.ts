import { createEvent } from "#base"
import { prisma } from "#database"
import { ActionRowBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle, type Interaction, type InteractionEditReplyOptions } from "discord.js"
import { button, buttons } from "../../components/buttons.js"
import { canManage } from "../../services/commandAccess.js"
import { ensureDefaultIcon, syncFestivity, withFestivityLock } from "../../services/festivity.js"
import { calendarPanel, festivityPreview } from "../../services/festivityUI.js"

export async function handleFestivityInteraction(interaction: Interaction) {
  if ((!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isModalSubmit()) || !interaction.customId.startsWith("festivity/")) return
  const [, owner, action, argument] = interaction.customId.split("/")
  const guild = interaction.guild
  if (!guild || owner !== interaction.user.id || !canManage(interaction, "festivity")) {
    await interaction.reply({ content: "Este painel é privado e exige acesso às festividades. Use /festivity panel para abrir o seu.", flags: ["Ephemeral"] })
    return
  }
  if (action === "duration" && interaction.isButton()) {
    await interaction.showModal(new ModalBuilder().setTitle("Testar no servidor").setCustomId(`festivity/${owner}/apply/${argument}`)
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("minutes")
        .setStyle(TextInputStyle.Short).setLabel("Duração em minutos (1 a 30)").setValue("2").setRequired(true))))
    return
  }
  if (interaction.isModalSubmit()) await interaction.deferReply({ flags: ["Ephemeral"] })
  else await interaction.deferUpdate()
  const show = (payload: InteractionEditReplyOptions) => interaction.editReply({ content: "", embeds: [], attachments: [], components: [], allowedMentions: { parse: [] }, ...payload })
  try {
    await withFestivityLock(guild.id, async () => {
      if (action === "page") {
        await show(await calendarPanel(guild.id, owner, Number(argument) || 0))
        return
      }
      if (action === "sync" || action === "restore") {
        if (action === "restore") await prisma.festivitySettings.updateMany({ where: { guildId: guild.id }, data: { previewUntil: null, previewImage: null, previewName: null } })
        const content = await syncFestivity(guild)
        await show({ content, ...await calendarPanel(guild.id, owner) })
        return
      }
      const id = interaction.isStringSelectMenu() ? interaction.values[0] : argument
      const where = { id, guildId: guild.id }
      const item = await prisma.festivity.findFirst({ where })
      if (!item) throw new Error("Essa festividade já foi removida. Abra /festivity panel.")
      if (action === "select" || action === "preview") {
        await show(festivityPreview(item, owner))
      } else if (action === "remove") {
        await show({ content: `Remover **${item.name}** do calendário anual?`, components: [buttons(
          button(`festivity/${owner}/delete/${id}`, "Confirmar remoção", ButtonStyle.Danger),
          button(`festivity/${owner}/preview/${id}`, "Voltar à prévia"))] })
      } else if (action === "delete") {
        await prisma.festivity.deleteMany({ where })
        const result = await syncFestivity(guild)
        await show({ content: `Festividade removida. ${result}`, ...await calendarPanel(guild.id, owner) })
      } else if (action === "test" || (action === "apply" && interaction.isModalSubmit())) {
        const minutes = interaction.isModalSubmit() ? Number(interaction.fields.getTextInputValue("minutes")) : 2
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30) throw new Error("Informe uma duração entre 1 e 30 minutos.")
        await ensureDefaultIcon(guild)
        await prisma.festivitySettings.update({ where: { guildId: guild.id }, data: { previewImage: item.image, previewName: item.serverName, previewUntil: new Date(Date.now() + minutes * 60000) } })
        await syncFestivity(guild)
        await show({ content: `Teste aplicado ao servidor por ${minutes} min.`, ...await calendarPanel(guild.id, owner) })
      } else throw new Error("Abra um novo painel com /festivity panel.")
    })
  } catch (error) {
    console.error("[Festivity] Falha no painel:", error)
    await show({ content: error instanceof Error && !("code" in error) ? error.message : "Não foi possível concluir. Confira as permissões do bot e abra /festivity panel." })
  }
}
export default createEvent({ name: "festivityControls", event: "interactionCreate", run: handleFestivityInteraction })
