import { createCommand } from "#base"
import { VoiceChannel } from "discord.js"
import { panel } from "../../services/tempvoice.js"
import { prisma } from "#database"

const command = createCommand({ name: "room", description: "Gerenciar sua sala temporária", dmPermission: false })
command.subcommand({
  name: "panel", description: "Abre os controles da sala temporária em que você está",
  async run(interaction) {
    await interaction.deferReply({ flags: ["Ephemeral"] })
    try {
      const member = await interaction.guild!.members.fetch(interaction.user.id)
      const channel = member.voice.channel
      if (!(channel instanceof VoiceChannel) || !await prisma.tempVoiceChannel.findUnique({ where: { channelId: channel.id } })) {
        await interaction.editReply("Entre em uma sala temporária primeiro."); return
      }
      await interaction.editReply(await panel(channel))
    } catch (error) { console.error(error); await interaction.editReply("Não foi possível abrir o painel. Confira os logs e as permissões do bot.") }
  },
})
