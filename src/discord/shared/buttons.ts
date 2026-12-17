import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";

export function button(
	id: string,
	label: string,
	style = ButtonStyle.Secondary,
	emoji?: string,
) {
	const component = new ButtonBuilder()
		.setCustomId(id)
		.setLabel(label)
		.setStyle(style);
	if (emoji) component.setEmoji(emoji);
	return component;
}

export function buttons(...items: ButtonBuilder[]) {
	return new ActionRowBuilder<ButtonBuilder>().addComponents(items);
}
