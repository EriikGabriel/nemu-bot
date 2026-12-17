import { canManage } from "@shared/commandAccess.js"
import { brBuilder } from "@lib/text.js"
import { createResponder } from "#base"
import { isValidNumber, parseDelay } from "@commands/tempvoice/system/helpers.js"
import {
  createSystemCreatedContainer,
  createSystemEditedContainer,
  createSystemIdNotFoundContainer,
} from "@features/tempvoice/systemsContainer.js"
import { prisma } from "#database"
import { ResponderType } from "@constatic/base"
import { createContainer, createSection } from "@magicyan/discord"
import type { ModalData, ModalSubmitInteraction } from "discord.js"

type SelectInputModalData = ModalData & { values: string[] }

type FormData = {
  name: string
  category: string
  delayValue: string
}

type ActionHandler = (interaction: ModalSubmitInteraction, data: FormData, systemId?: string) => Promise<void>

const handleCreate: ActionHandler = async (interaction, data) => {
  await prisma.tempVoiceSystem.create({
    data: {
      guildId: interaction.guild!.id,
      name: data.name,
      categoryId: data.category,
      deleteDelay: parseDelay(data.delayValue),
    },
  })

  const container = createSystemCreatedContainer(
    data.name,
    `<#${data.category}>`,
    data.delayValue || "0 segundos (padrão)",
  )

  await interaction.reply({
    flags: ["IsComponentsV2", "Ephemeral"],
    components: [container],
  })
}

const handleEdit: ActionHandler = async (interaction, data, systemId) => {
  if (!systemId) {
    const container = createSystemIdNotFoundContainer()

    await interaction.reply({
      flags: ["IsComponentsV2", "Ephemeral"],
      components: [container],
    })
    return
  }

  await prisma.tempVoiceSystem.update({
    where: {
      id: systemId,
    },
    data: {
      name: data.name,
      categoryId: data.category,
      deleteDelay: parseDelay(data.delayValue),
    },
  })

  const container = createSystemEditedContainer(
    data.name,
    `<#${data.category}>`,
    data.delayValue || "0 segundos (padrão)",
  )

  await interaction.reply({
    flags: ["IsComponentsV2", "Ephemeral"],
    components: [container],
  })
}

const actionHandlers: Record<string, ActionHandler> = {
  create: handleCreate,
  edit: handleEdit,
}

createResponder({
  customId: "tempvoice/system/:action/:systemId",
  types: [ResponderType.Modal],

  async run(interaction: ModalSubmitInteraction, { action, systemId }) {
    if (!interaction.guild || !canManage(interaction, "config")) {
      await interaction.reply({
        content: "Somente administradores e moderadores podem configurar o TempVoice.",
        flags: ["Ephemeral"],
      })
      return
    }

    if (systemId !== "_") {
      const system = await prisma.tempVoiceSystem.findUnique({ where: { id: systemId } })

      if (!system || system.guildId !== interaction.guild.id) {
        await interaction.reply({ content: "Sistema não encontrado neste servidor.", flags: ["Ephemeral"] })
        return
      }
    }

    const fields = interaction.fields

    const formData: FormData = {
      name: fields.getTextInputValue("name").trim(),
      category: (fields.getField("category") as SelectInputModalData).values[0],
      delayValue: fields.getTextInputValue("delete_delay"),
    }

    const category = interaction.guild.channels.cache.get(formData.category)

    if (!formData.name || formData.name.length > 100 || category?.type !== 4) {
      await interaction.reply({
        content: "Informe nome de 1–100 caracteres e uma categoria deste servidor.",
        flags: ["Ephemeral"],
      })
      return
    }

    if (formData.delayValue && !isValidNumber(formData.delayValue)) {
      const container = createContainer(
        "#e74c3c",
        createSection({
          content: brBuilder(
            "## ❌ Erro de Validação",
            "Informe um tempo entre zero e 1 dia.",
            "",
            "Exemplos: `30s`, `5min` ou `1h`.",
          ),
          thumbnail: "https://i.imgur.com/GjNu2Gv.png",
        }),
      )

      await interaction.reply({
        flags: ["IsComponentsV2", "Ephemeral"],
        components: [container],
      })
      return
    }

    const handler = actionHandlers[action]

    if (!handler) {
      const container = createContainer(
        "#e74c3c",
        createSection({
          content: brBuilder(
            "## ❌ Erro Interno",
            `Ação \`${action}\` não reconhecida.`,
            "",
            "Por favor, tente novamente.",
          ),
          thumbnail: "https://i.imgur.com/GjNu2Gv.png",
        }),
      )

      await interaction.reply({
        flags: ["IsComponentsV2", "Ephemeral"],
        components: [container],
      })
      return
    }

    await handler(interaction, formData, systemId)
  },
})
