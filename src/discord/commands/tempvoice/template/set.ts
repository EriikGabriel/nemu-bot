import { canManage } from "../../../services/commandAccess.js"
import {
  createBitrateInput,
  createInheritVoiceSettingsInput,
  createPrivacyInput,
  createNameTemplateInput,
  createUserLimitInput,
} from "#commands/tempvoice/template/helpers.js"
import { createSystemNotFoundContainer } from "#components"
import { prisma } from "#database"
import { createModalFields } from "@magicyan/discord"
import { ApplicationCommandOptionType } from "discord.js"
import group from "./group.js"

group.subcommand({
  name: "set",
  description: "Define ou atualiza um template de canal temporário",
  options: [
    {
      name: "system",
      autocomplete: true,
      description: "Nome do sistema de canais temporários.",
      type: ApplicationCommandOptionType.String,
      required: true,
    },
    {
      name: "type",
      description: "Tipo do template.",
      type: ApplicationCommandOptionType.String,
      required: true,
      choices: [
        { name: "GAMES 🎮", value: "GAMES" },
        { name: "QUARTINHOS 🏠", value: "QUARTINHOS" },
      ],
    },
  ],

  async run(interaction) {
    if (!interaction.guild || !canManage(interaction, "config")) {
      await interaction.reply({ content: "Somente administradores e moderadores podem configurar o TempVoice.", flags: ["Ephemeral"] }); return
    }
    const { options, guild } = interaction

    const systemName = options.getString("system", true)
    const templateType = options.getString("type", true)

    const system = await prisma.tempVoiceSystem.findUnique({
      where: { guildId_name: { guildId: guild.id, name: systemName } },
      include: {
        templates: {
          where: {
            type: templateType as "GAMES" | "QUARTINHOS",
          },
        },
      },
    })

    if (!system) {
      const container = createSystemNotFoundContainer(systemName)

      await interaction.reply({
        flags: ["IsComponentsV2", "Ephemeral"],
        components: [container],
      })

      return
    }

    const existingTemplate = system.templates[0]

    await interaction.showModal({
      title: `Definir template ${templateType}`,
      customId: `tempvoice/template/set/${system.id}/${templateType}`,
      components: createModalFields(
        createPrivacyInput(existingTemplate?.privacy ?? (templateType === "GAMES" ? "OPEN" : "CLOSED")),
        createNameTemplateInput(
          existingTemplate?.nameTemplate,
          templateType === "GAMES"
        ),
        createUserLimitInput(existingTemplate?.userLimit?.toString()),
        createBitrateInput(existingTemplate?.bitrate?.toString()),
        createInheritVoiceSettingsInput(existingTemplate?.inheritVoiceSettings ?? false)
      ),
    })

    return
  },
})
