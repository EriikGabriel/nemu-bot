import { createCommand } from "#base"
import { VoiceChannel } from "discord.js"
import { authorize, panel } from "../../services/tempvoice.js"

const command = createCommand({ name: "room", description: "Gerenciar sua sala temporária", dmPermission: false })
command.subcommand({
  name: "panel", description: "Abre os controles da sala temporária em que você está",
  async run(interaction) {
    await interaction.deferReply({ flags: ["Ephemeral"] })
    try {
      const member = await interaction.guild!.members.fetch(interaction.user.id)
      const channel = member.voice.channel
      if (!(channel instanceof VoiceChannel)) {
        await interaction.editReply("Entre em uma sala temporária primeiro."); return
      }
      await authorize(member, channel.id)
      await interaction.editReply(await panel(channel))
    } catch (error) { console.error(error); await interaction.editReply(error instanceof Error && !("code" in error) ? error.message : "Não foi possível abrir o painel. Confira as permissões do bot.") }
  },
})
