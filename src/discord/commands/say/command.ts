import { ApplicationCommandOptionType as Option, ChannelType, MessageFlags, PermissionFlagsBits } from "discord.js"
import { createCommand } from "#base"

const ephemeral = MessageFlags.Ephemeral
const maxMessageLength = 2000

createCommand({
  name: "say",
  description: "Envie uma mensagem da Nemu em um canal — Apenas administradores",
  defaultMemberPermissions: 0n,
  dmPermission: false,
  options: [
    {
      name: "canal",
      description: "Canal em que a Nemu vai enviar a mensagem",
      type: Option.Channel,
      required: true,
      channelTypes: [
        ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread,
        ChannelType.PrivateThread, ChannelType.AnnouncementThread, ChannelType.GuildVoice, ChannelType.GuildStageVoice,
      ],
    },
    {
      name: "mensagem",
      description: "Texto que a Nemu vai publicar",
      type: Option.String,
      required: true,
      maxLength: maxMessageLength,
    },
  ],
  async run(interaction) {
    const { guild, memberPermissions, options } = interaction
    if (!guild || !memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({ content: "Apenas administradores podem usar /say.", flags: ephemeral })
      return
    }

    const content = options.getString("mensagem", true)
    if (!content.trim() || content.length > maxMessageLength) {
      await interaction.reply({ content: "Escreva uma mensagem de até 2.000 caracteres.", flags: ephemeral })
      return
    }

    const { id: channelId } = options.getChannel("canal", true)
    await interaction.deferReply({ flags: ephemeral })
    let url: string
    try {
      const channel = await guild.channels.fetch(channelId)
      if (!channel?.isSendable() || channel.guildId !== guild.id) {
        await interaction.editReply("Escolha um canal deste servidor que aceite mensagens.")
        return
      }
      const sent = await channel.send({
        content,
        allowedMentions: { parse: [] },
        nonce: interaction.id,
        enforceNonce: true,
      })
      url = sent.url
    } catch (error) {
      console.warn("[Say] Falha ao enviar mensagem", guild.id, channelId, (error as { code?: number | string })?.code)
      await interaction.editReply("Não consegui enviar a mensagem. Confira se a Nemu tem acesso e permissão para escrever no canal.")
      return
    }

    await interaction.editReply({
      content: `Mensagem enviada em <#${channelId}>. [Abrir mensagem](<${url}>).`,
      allowedMentions: { parse: [] },
    })
  },
})
