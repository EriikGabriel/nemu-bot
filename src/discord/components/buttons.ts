import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js"

export function button(id: string, label: string, style = ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style)
}
export function buttons(...items: ButtonBuilder[]) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(items)
}
