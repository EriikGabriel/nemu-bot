import { helloWorldMessage, languageChoices } from "@features/dev/helloWorld.js"
import { openPairRoom, PairRoomError } from "@features/dev/pair.js"
import { button, buttons } from "@shared/buttons.js"
import {
  ApplicationCommandOptionType as Option,
  ButtonStyle,
  channelLink,
  ComponentType,
  EmbedBuilder,
  escapeMarkdown,
  MessageFlags,
} from "discord.js"
import { createCommand } from "#base"

const maxBinaryBytes = 220
const ephemeral = MessageFlags.Ephemeral
const confirmPairId = "dev-pair/confirm"
const cancelPairId = "dev-pair/cancel"
const pairConfirmationWindow = 120_000

export const command = createCommand({
  name: "dev",
  description: "Crie salas de pair programming e explore programação",
  dmPermission: false,
})

command.subcommand({
  name: "pair",
  description: "Crie uma sala de voz temporária para programar em dupla",
  options: [
    { name: "tema", description: "Assunto da sessão", type: Option.String, required: true, maxLength: 80 },
    { name: "tecnologia", description: "Linguagem ou ferramenta", type: Option.String, maxLength: 80 },
    { name: "objetivo", description: "O que você quer fazer na sessão", type: Option.String, maxLength: 300 },
    { name: "link", description: "Link de contexto da sessão", type: Option.String, maxLength: 300 },
    { name: "sistema", description: "Nome do sistema de salas temporárias, se houver mais de um", type: Option.String, maxLength: 100 },
  ],
  async run(interaction) {
    const guild = interaction.guild
    const sourceChannelId = guild?.voiceStates.cache.get(interaction.user.id)?.channelId
    if (!guild || !sourceChannelId) {
      await interaction.reply({
        content: "Entre em uma call deste servidor para usar /dev pair. Assim o Nemu pode mover você após a confirmação.",
        flags: ephemeral,
      })
      return
    }

    const topic = interaction.options.getString("tema", true).replace(/\s+/gu, " ").trim()
    if (!topic) {
      await interaction.reply({ content: "Informe um tema para a sessão.", flags: ephemeral })
      return
    }

    await interaction.deferReply({ flags: ephemeral })
    const prompt = await interaction.editReply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xfca620)
          .setTitle("Abrir sala de pair programming?")
          .setDescription("Ao confirmar, o Nemu abre sua sala temporária e move você da call atual.")
          .addFields({ name: "Tema", value: escapeMarkdown(topic) }),
      ],
      components: [
        buttons(
          button(confirmPairId, "Confirmar e entrar", ButtonStyle.Primary),
          button(cancelPairId, "Cancelar"),
        ),
      ],
      allowedMentions: { parse: [] },
    })

    try {
      const choice = await prompt.awaitMessageComponent({
        componentType: ComponentType.Button,
        filter: (click) => click.user.id === interaction.user.id &&
          (click.customId === confirmPairId || click.customId === cancelPairId),
        time: pairConfirmationWindow,
      })
      if (choice.customId === cancelPairId) {
        await choice.update({ content: "Sessão de pair programming cancelada.", embeds: [], components: [] })
        return
      }
      await choice.update({ content: "Preparando sua sala de pair programming…", embeds: [], components: [] })

      const member = await guild.members.fetch(interaction.user.id)
      const { channel, reused, panelReady } = await openPairRoom(member, {
        topic,
        technology: interaction.options.getString("tecnologia"),
        goal: interaction.options.getString("objetivo"),
        url: interaction.options.getString("link"),
        systemName: interaction.options.getString("sistema"),
      }, sourceChannelId)
      const link = `[Abrir chat da sala](${channelLink(channel.id, guild.id)})`
      await interaction.editReply({
        content: null,
        embeds: [
          new EmbedBuilder()
            .setColor(0xfca620)
            .setTitle("Você está na sala de pair programming")
            .setDescription([
              reused ? "Sua sala neste sistema já estava aberta." : "Sua sala começa oculta.",
              link,
              panelReady
                ? "Use **Acesso e membros → Convidar** no chat da sala para chamar outras pessoas."
                : "O painel ainda não apareceu. Use /dev pair novamente para tentar publicá-lo.",
            ].join("\n")),
        ],
        allowedMentions: { parse: [] },
      })
    } catch (error) {
      const expired = (error as { code?: string }).code === "InteractionCollectorError"
      if (!expired && !(error instanceof PairRoomError)) console.error("[Dev] Falha ao abrir sala de pair programming", error)
      const content = expired
        ? "A confirmação expirou. Use /dev pair para tentar de novo."
        : error instanceof PairRoomError
          ? error.message
          : "Não foi possível abrir a sala. Confira se o Nemu pode criar canais e mover membros."
      await interaction.editReply({ content, embeds: [], components: [], allowedMentions: { parse: [] } })
    }
  },
})

command.subcommand({
  name: "binary",
  description: "Converta texto em bytes UTF-8 escritos em binário",
  options: [
    { name: "texto", description: "Texto para converter, com até 220 bytes UTF-8", type: Option.String, required: true, maxLength: maxBinaryBytes },
  ],
  async run(interaction) {
    const original = interaction.options.getString("texto", true)
    const bytes = Buffer.from(original, "utf8")
    if (bytes.length > maxBinaryBytes) {
      await interaction.reply({
        content: "Use até 220 bytes em UTF-8. Acentos e emojis podem ocupar mais de um byte.",
        flags: ephemeral,
      })
      return
    }

    const rows = []
    for (let offset = 0; offset < bytes.length; offset += 8) {
      const row = bytes.subarray(offset, offset + 8)
      rows.push(Array.from(row, (byte) => byte.toString(2).padStart(8, "0")).join(" "))
    }
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(0xfca620)
          .setTitle("Texto em binário")
          .setDescription([
            "**Texto original**",
            escapeMarkdown(original),
            "",
            "**Binário**",
            `\`\`\`text\n${rows.join("\n")}\n\`\`\``,
          ].join("\n"))
          .setFooter({ text: `UTF-8 · ${bytes.length} ${bytes.length === 1 ? "byte" : "bytes"}` }),
      ],
      flags: ephemeral,
      allowedMentions: { parse: [] },
    })
  },
})

command.subcommand({
  name: "hello-world",
  description: "Veja exemplos de Hello, world! em várias linguagens",
  options: [
    { name: "linguagem", description: "Linguagem do exemplo", type: Option.String, choices: languageChoices },
  ],
  async run(interaction) {
    await interaction.reply({
      ...helloWorldMessage(interaction.user.id, interaction.options.getString("linguagem")),
      flags: ephemeral,
    })
  },
})
