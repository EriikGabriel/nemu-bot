import {
	ActionRowBuilder,
	type APISelectMenuOption,
	type ButtonBuilder,
	type ChannelSelectMenuBuilder,
	ContainerBuilder,
	MessageFlags,
	type RoleSelectMenuBuilder,
	SectionBuilder,
	SeparatorBuilder,
	StringSelectMenuBuilder,
	TextDisplayBuilder,
	ThumbnailBuilder,
} from "discord.js";

export function panelMenu(
	id: string,
	placeholder: string,
	options: APISelectMenuOption[],
) {
	return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
		new StringSelectMenuBuilder()
			.setCustomId(id)
			.setPlaceholder(placeholder)
			.addOptions(options),
	);
}

interface PanelSection {
	heading?: string;
	row:
		| ActionRowBuilder<ButtonBuilder>
		| ActionRowBuilder<StringSelectMenuBuilder>
		| ActionRowBuilder<ChannelSelectMenuBuilder>
		| ActionRowBuilder<RoleSelectMenuBuilder>;
}

export function panelCard(
	color: number,
	title: string,
	body: string,
	sections: PanelSection[] = [],
	thumbnail?: { url: string; description: string },
) {
	const card = new ContainerBuilder().setAccentColor(color);
	const summary = new TextDisplayBuilder().setContent(
		[title && `## ${title}`, body].filter(Boolean).join("\n").slice(0, 3500),
	);

	if (thumbnail) {
		card.addSectionComponents(
			new SectionBuilder()
				.addTextDisplayComponents(summary)
				.setThumbnailAccessory(
					new ThumbnailBuilder()
						.setURL(thumbnail.url)
						.setDescription(thumbnail.description),
				),
		);
	} else {
		card.addTextDisplayComponents(summary);
	}

	for (const { heading, row } of sections) {
		card.addSeparatorComponents(new SeparatorBuilder());
		if (heading)
			card.addTextDisplayComponents(
				new TextDisplayBuilder().setContent(`**${heading}**`),
			);
		card.addActionRowComponents(row.toJSON());
	}

	return {
		flags: MessageFlags.IsComponentsV2 as const,
		components: [card],
		allowedMentions: { parse: [] },
	};
}
