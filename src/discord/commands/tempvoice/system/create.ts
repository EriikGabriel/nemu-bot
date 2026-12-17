import {
	createCategorySelect,
	createDeleteDelayInput,
	createNameInput,
} from "@commands/tempvoice/system/helpers.js";
import { createModalFields } from "@magicyan/discord";
import { canManage } from "@shared/commandAccess.js";
import group from "./group.js";

group.subcommand({
	name: "create",
	description: "Criar um novo sistema de canais temporários — Apenas administradores",

	async run(interaction) {
		if (!interaction.guild || !canManage(interaction, "config")) {
			await interaction.reply({
				content:
					"Somente administradores e moderadores podem configurar o TempVoice.",
				flags: ["Ephemeral"],
			});
			return;
		}

		const { guild } = interaction;

		await interaction.showModal({
			title: "Criar canal de voz temporário",
			customId: "tempvoice/system/create/_",
			components: createModalFields(
				createNameInput(),
				createCategorySelect(guild),
				createDeleteDelayInput(),
			),
		});

		return;
	},
});
