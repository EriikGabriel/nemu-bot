import { createEvent } from "#base"
import { prisma } from "#database"
import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, StringSelectMenuBuilder, UserSelectMenuBuilder, PermissionFlagsBits } from "discord.js"
import { applyAccess, authorize, privacyLabels, privacyModes, refreshPanel, serialize, transferOwner } from "../../services/tempvoice.js"
import type { Privacy } from "../../services/tempvoice.js"

export default createEvent({
  name: "tempvoiceControls", event: "interactionCreate",
  async run(interaction) {
    if ((!interaction.isButton() && !interaction.isStringSelectMenu() && !interaction.isUserSelectMenu() && !interaction.isModalSubmit()) || !interaction.customId.startsWith("tv/")) return
    if (!interaction.guild) return
    const [, channelId, action, expectedOwner] = interaction.customId.split("/")
    try {
      const member = await interaction.guild.members.fetch(interaction.user.id)
      if (interaction.isButton()) {
        const { record, channel } = await authorize(member, channelId)
        const customId = `tv/${channelId}/${action}/${record.ownerId}`
        if (action === "config") {
          await interaction.showModal(new ModalBuilder().setCustomId(customId).setTitle("Configurar sala").addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("name").setLabel("Nome").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100).setValue(channel.name)),
            new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("limit").setLabel("Limite (0–99; zero = sem limite)").setStyle(TextInputStyle.Short).setRequired(true).setValue(String(channel.userLimit))),
          )); return
        }
        if (action === "privacy") {
          await interaction.reply({ flags: ["Ephemeral"], components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(customId).setPlaceholder("Privacidade").addOptions(privacyModes.map(value => ({label: privacyLabels[value],value}))))] }); return
        }
        if (!["invite","revoke","block","unblock","kick","transfer"].includes(action)) throw new Error("Controle inválido.")
        await interaction.reply({ flags: ["Ephemeral"], content: "Selecione um membro. Convites não enviam DM automaticamente.", components: [new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(new UserSelectMenuBuilder().setCustomId(customId).setPlaceholder("Membro").setMaxValues(1))] }); return
      }
      await interaction.deferReply({ flags: ["Ephemeral"] })
      await serialize(`room:${channelId}`, async () => {
        const { record, channel } = await authorize(member, channelId, expectedOwner)
        let message = "Configuração atualizada."
        if (interaction.isModalSubmit() && action === "config") {
          const name = interaction.fields.getTextInputValue("name").trim()
          const raw = interaction.fields.getTextInputValue("limit").trim()
          const limit = Number(raw)
          if (!name || name.length > 100 || !/^\d+$/.test(raw) || !Number.isInteger(limit) || limit < 0 || limit > 99) throw new Error("Informe nome de 1–100 caracteres e limite inteiro de 0–99.")
          await channel.edit({ name, userLimit: limit })
        } else if (interaction.isStringSelectMenu() && action === "privacy") {
          const privacy = interaction.values[0] as Privacy
          if (!privacyModes.includes(privacy)) throw new Error("Privacidade inválida.")
          await prisma.tempVoiceChannel.update({ where: { channelId }, data: { privacy } })
          await applyAccess(channel)
        } else if (interaction.isUserSelectMenu()) {
          const userId = interaction.values[0]
          const target = await interaction.guild!.members.fetch(userId)
          if (action === "transfer") {
            if (target.user.bot || target.voice.channelId !== channelId) throw new Error("Escolha uma pessoa presente na sala.")
            await transferOwner(channel, userId)
          } else {
            if (target.id === record.ownerId || target.id === interaction.client.user.id || target.permissions.has(PermissionFlagsBits.ManageChannels)) throw new Error("O dono, o bot e moderadores não podem ter o acesso alterado por estes controles.")
            const entry = record.access.find(x => x.userId === userId)
            if (action === "invite") {
              if (entry?.kind === "BLOCK") throw new Error("Desbloqueie esse membro antes de convidar.")
              await prisma.tempVoiceAccess.upsert({ where: { channelId_userId: { channelId, userId } }, create: { channelId, userId, kind: "ALLOW" }, update: { kind: "ALLOW" } })
              await applyAccess(channel)
              message = `Acesso liberado. Compartilhe este link: https://discord.com/channels/${interaction.guildId}/${channelId}`
            } else if (action === "block") {
              await prisma.tempVoiceAccess.upsert({ where: { channelId_userId: { channelId, userId } }, create: { channelId, userId, kind: "BLOCK" }, update: { kind: "BLOCK" } })
              await applyAccess(channel)
              if (target.voice.channelId === channelId) await target.voice.disconnect("Bloqueado pelo dono da sala")
            } else if (action === "revoke" || action === "unblock") {
              await prisma.tempVoiceAccess.deleteMany({ where: { channelId, userId, kind: action === "revoke" ? "ALLOW" : "BLOCK" } })
              await applyAccess(channel)
              if (action === "revoke" && entry?.kind === "ALLOW" && record.privacy !== "OPEN" && target.voice.channelId === channelId) await target.voice.disconnect("Convite revogado")
            } else if (action === "kick") {
              if (target.voice.channelId !== channelId) throw new Error("Esse membro não está na sala.")
              await target.voice.disconnect("Removido pelo dono da sala")
            } else throw new Error("Controle inválido.")
          }
        } else throw new Error("Controle inválido. Abra o painel novamente.")
        await refreshPanel(channel)
        await interaction.editReply({ content: message, allowedMentions: { parse: [] } })
      })
    } catch (error) {
      console.error("[TempVoice] Controle falhou", error)
      const content = error instanceof Error && !("code" in error) ? error.message : "Não foi possível concluir. Confira as permissões do bot e tente novamente."
      if (interaction.deferred || interaction.replied) await interaction.editReply({ content }).catch(console.error)
      else await interaction.reply({ content, flags: ["Ephemeral"] }).catch(console.error)
    }
  },
})
