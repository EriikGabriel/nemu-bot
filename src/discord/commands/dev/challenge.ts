import { CodegolfError, syncCodegolf } from "@features/dev/codegolf.js"
import { challengeCard } from "@features/dev/devChallengeUi.js"
import { canManage } from "@shared/commandAccess.js"
import { validateDecorativeRole } from "@shared/decorativeRole.js"
import { ApplicationCommandOptionType as Option, ChannelType, MessageFlags } from "discord.js"
import { command } from "./command.js"

command.subcommand({
  name: "challenge",
  description: "Abra o Desafio Dev do Quartinho",
  options: [
    {
      name: "canal",
      description: "Defina o canal das rodadas — Apenas administradores",
      type: Option.Channel,
      channelTypes: [ChannelType.GuildText],
    },
    {
      name: "cargo",
      description: "Defina o cargo do campeão semanal — Apenas administradores",
      type: Option.Role,
    },
  ],
  async run(interaction) {
    const guild = interaction.guild
    const channel = interaction.options.getChannel("canal")
    const selectedRole = interaction.options.getRole("cargo")
    if (!guild || ((channel || selectedRole) && !canManage(interaction, "config"))) {
      await interaction.reply({
        content: "Apenas a administração e a moderação podem configurar o desafio.",
        flags: MessageFlags.Ephemeral,
      })
      return
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral })
    try {
      if (selectedRole) {
        const [role, actor] = await Promise.all([
          guild.roles.fetch(selectedRole.id),
          guild.members.fetch(interaction.user.id),
        ])
        if (!role) throw new CodegolfError("Este cargo não está mais disponível neste servidor.")
        try {
          validateDecorativeRole(role, actor)
        } catch (error) {
          if (error instanceof Error) throw new CodegolfError(error.message)
          throw error
        }
      }
      const current = await syncCodegolf(guild, { channelId: channel?.id, winnerRoleId: selectedRole?.id })
      await interaction.editReply(current
        ? challengeCard(current.round, current.quiz, current.winnerRoleId)
        : "Peça à administração para indicar um canal com /dev challenge canal.")
    } catch (error) {
      if (!(error instanceof CodegolfError)) console.error("[Desafio Dev] Falha ao abrir a rodada", guild.id, error)
      await interaction.editReply(error instanceof CodegolfError ? error.message : "A rodada está indisponível agora. Tente novamente em instantes.")
    }
  },
})
