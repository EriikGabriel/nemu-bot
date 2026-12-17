import { createCommand } from "#base"
import { VoiceChannel } from "discord.js"
import { createRoomPanel } from "../../components/tempvoice/featuresContainer.js"
import { authorize } from "../../services/tempvoice.js"

const command = createCommand({ name: "room", description: "Gerenciar sua sala temporária", dmPermission: false })
command.subcommand({
  name: "panel", description: "Mostra o resumo privado da sala temporária em que você está",
  async run(interaction) {
    await interaction.deferReply({ flags: ["Ephemeral"] })
    try {
      const member = await interaction.guild!.members.fetch(interaction.user.id)
      const voice = member.voice.channel
      if (!(voice instanceof VoiceChannel)) {
        await interaction.editReply("Entre em uma sala temporária primeiro.")
        return
      }
      const { record, channel } = await authorize(member, voice.id)
      await interaction.editReply(createRoomPanel(channel, record, interaction.user.id))
    } catch (error) {
      console.error("[TempVoice] Falha ao abrir painel", error)
      await interaction.editReply(error instanceof Error && !("code" in error)
        ? error.message
        : "Não foi possível abrir o painel. Confira as permissões do bot.")
    }
  },
})
