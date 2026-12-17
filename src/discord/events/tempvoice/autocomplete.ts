import { canManage } from "@shared/commandAccess.js";
import type { AutocompleteInteraction } from "discord.js";
import { createEvent } from "#base";
import { prisma } from "#database";

export async function systemChoices(interaction: AutocompleteInteraction) {
	if (!interaction.guild || !canManage(interaction, "config")) return [];
	const systems = await prisma.tempVoiceSystem.findMany({
		where: {
			guildId: interaction.guild.id,
			name: { contains: interaction.options.getFocused(), mode: "insensitive" },
		},
		select: { name: true },
		orderBy: { name: "asc" },
		take: 25,
	});
	return systems.map(({ name }) => ({ name, value: name }));
}

// O roteador da biblioteca não resolve autocomplete dentro de grupos de subcomandos.
export default createEvent({
	name: "tempvoiceAutocomplete",
	event: "interactionCreate",
	async run(interaction) {
		if (
			!interaction.isAutocomplete() ||
			interaction.commandName !== "tempvoice"
		)
			return;
		await interaction.respond(await systemChoices(interaction));
	},
});
