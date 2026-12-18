import { type Guild, PermissionFlagsBits } from "discord.js"

export async function cinemaChannel(guild: Guild, channelId: string) {
  const channel = await guild.channels.fetch(channelId)
  if (!channel?.isTextBased() || !channel.isSendable() || channel.isThread())
    throw new Error("Configure um canal de texto acessível com /cinema setup.")
  const me = await guild.members.fetchMe()
  const permissions = channel.permissionsFor(me)

  if (
    !permissions?.has([
      PermissionFlagsBits.ViewChannel,
      PermissionFlagsBits.SendMessages,
      PermissionFlagsBits.EmbedLinks,
      PermissionFlagsBits.ReadMessageHistory,
    ])
  )
    throw new Error(
      "O bot precisa de Ver canal, Enviar mensagens, Inserir links e Ler histórico no canal do cinema.",
    )

  return channel
}
