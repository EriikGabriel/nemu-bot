import {
  ActionRowBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  LabelBuilder,
  ModalBuilder,
  RoleSelectMenuBuilder,
  TextDisplayBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js"
import { prisma } from "#database"
import {
  defaultBirthdayMessage,
  defaultBotBirthdayMessage,
  birthdayMessageVariables,
} from "./birthdayMessages.js"
import { panelCard, panelMenu } from "@shared/panels.js"
import { button, buttons } from "@shared/buttons.js"

export const birthdayCard = panelCard.bind(null, 0xc76788)
const menu = (userId: string) => `birthday-panel/${userId}/actions`

export async function birthdayPanel(
  guildId: string,
  userId: string,
  {
    administrator = false,
    notice,
  }: {
    administrator?: boolean
    notice?: string
  } = {},
) {
  const config = await prisma.guildConfig.findUnique({
    where: { guildId },
    select: {
      birthdayChannelId: true,
      birthdayMessage: true,
      birthdayRoleId: true,
      birthdayBotMessage: true,
    },
  })
  const announcement = [
    { value: "channel", label: "Escolher canal", emoji: { name: "📣" } },
    { value: "message", label: "Editar mensagem", emoji: { name: "✏️" } },
    { value: "preview", label: "Ver prévia privada", emoji: { name: "👁️" } },
  ]
  if (config?.birthdayMessage)
    announcement.push({ value: "reset", label: "Restaurar mensagem padrão", emoji: { name: "↩️" } })
  const roles = [{ value: "role", label: "Escolher cargo", emoji: { name: "🎖️" } }]
  if (config?.birthdayRoleId)
    roles.push({ value: "disable-role", label: "Desativar cargo temporário", emoji: { name: "✖️" } })
  const botActions = [
    { value: "bot-message", label: "Editar mensagem da Nemu", emoji: { name: "✏️" } },
    { value: "bot-preview", label: "Ver prévia da mensagem da Nemu", emoji: { name: "👁️" } },
  ]
  if (config?.birthdayBotMessage)
    botActions.push({ value: "bot-reset", label: "Restaurar mensagem da Nemu", emoji: { name: "↩️" } })

  return birthdayCard(
    "🎂 Aniversários",
    [
      notice,
      `**Canal de anúncios** · ${config?.birthdayChannelId ? `<#${config.birthdayChannelId}>` : "A escolher"}`,
      `**Mensagem** · ${config?.birthdayMessage ? "Personalizada" : "Padrão"}`,
      administrator && `**Mensagem da Nemu** · ${config?.birthdayBotMessage ? "Personalizada" : "Padrão"}`,
      `**Cargo do dia** · ${config?.birthdayRoleId ? `<@&${config.birthdayRoleId}>` : "Desativado"}`,
      "-# Anúncios às 00:00 e cargo temporário no horário de São Paulo.",
    ]
      .filter(Boolean)
      .join("\n"),
    [
      { heading: "Anúncios", row: panelMenu(menu(userId), "Configurar anúncios", announcement) },
      {
        heading: "Cargo temporário",
        row: panelMenu(`${menu(userId)}/role`, "Configurar cargo do dia", roles),
      },
      ...(administrator
        ? [
            {
              heading: "Aniversário da Nemu",
              row: panelMenu(`${menu(userId)}/bot`, "Configurar aniversário da Nemu", botActions),
            },
          ]
        : []),
    ],
  )
}

const back = (userId: string) => ({
  row: buttons(button(`birthday-panel/${userId}/back`, "Voltar ao painel", undefined, "↩️")),
})

export function birthdayChannelPicker(userId: string) {
  return birthdayCard("Canal de aniversários", "Escolha onde o Nemu publicará os anúncios.", [
    {
      row: new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
        new ChannelSelectMenuBuilder()
          .setCustomId(`birthday-panel/${userId}/channel`)
          .setPlaceholder("Selecionar canal")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      ),
    },
    back(userId),
  ])
}

export function birthdayRolePicker(userId: string) {
  return birthdayCard(
    "Cargo de aniversário",
    "Escolha um cargo decorativo. O Nemu o entrega no dia e retira depois.",
    [
      {
        row: new ActionRowBuilder<RoleSelectMenuBuilder>().addComponents(
          new RoleSelectMenuBuilder()
            .setCustomId(`birthday-panel/${userId}/role`)
            .setPlaceholder("Selecionar cargo"),
        ),
      },
      back(userId),
    ],
  )
}

export function birthdayMessageModal(userId: string, message: string | null, bot = false) {
  const input = new TextInputBuilder()
    .setCustomId("message")
    .setValue(message ?? (bot ? defaultBotBirthdayMessage : defaultBirthdayMessage))
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(1900)
  return new ModalBuilder()
    .setCustomId(`birthday-panel/${userId}/${bot ? "save-bot-message" : "save-message"}`)
    .setTitle(bot ? "Anúncio da Nemu" : "Personalizar anúncio")
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(birthdayMessageVariables))
    .addLabelComponents(new LabelBuilder().setLabel("Mensagem de aniversário").setTextInputComponent(input))
}

export function birthdayMessagePreview(userId: string, message: string, bot = false) {
  return birthdayCard(bot ? "Prévia do anúncio da Nemu" : "Prévia do anúncio", message, [back(userId)])
}
