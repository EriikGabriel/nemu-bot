import { festivityModal } from "@features/festivity/festivityUI.js";
import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { prisma } from "#database";
import type { FestivityAction } from "./interaction.js";

export async function openFestivityForm({ interaction, guild, owner, action, argument, viaMenu }: FestivityAction) {
	if (interaction.isModalSubmit()) return false;

	if (viaMenu && action === "create") {
		await interaction.showModal(festivityModal(owner));
		return true;
	}

	if (
		interaction.isStringSelectMenu() &&
		(action === "edit" || action === "edit-select")
	) {
		const id = action === "edit-select" ? interaction.values[0] : argument;

		try {
			if (!id) throw new Error("Selecione uma festividade no painel.");
			const item = await prisma.festivity.findFirst({
				where: { id, guildId: guild.id },
				select: {
					id: true,
					name: true,
					startDay: true,
					endDay: true,
					serverName: true,
				},
			});
			if (!item)
				throw new Error(
					"Essa festividade já foi removida. Abra /festivity panel.",
				);
			await interaction.showModal(festivityModal(owner, item));
		} catch (error) {
			console.error("[Festivity] Falha ao abrir edição:", error);
			await interaction.reply({
				content:
					error instanceof Error && !("code" in error)
						? error.message
						: "Não foi possível abrir a edição.",
				flags: ["Ephemeral"],
			});
		}

		return true;
	}

	if (action === "duration" && (interaction.isButton() || viaMenu)) {
		await interaction.showModal(
			new ModalBuilder()
				.setTitle("Testar no servidor")
				.setCustomId(`festivity/${owner}/apply/${argument}`)
				.addComponents(
					new ActionRowBuilder<TextInputBuilder>().addComponents(
						new TextInputBuilder()
							.setCustomId("minutes")
							.setStyle(TextInputStyle.Short)
							.setLabel("Duração em minutos (1 a 30)")
							.setValue("2")
							.setRequired(true),
					),
				),
		);
		return true;
	}

	return false;
}
