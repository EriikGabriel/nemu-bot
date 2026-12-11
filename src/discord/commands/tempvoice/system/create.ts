import { createModalFields } from "@magicyan/discord";
import {
	createCategorySelect,
	createDeleteDelayInput,
	createNameInput,
} from "#commands/tempvoice/system/helpers.js";
import group from "./group.js";

group.subcommand({
	name: "create",
	description: "Criar um novo sistema de canais temporários",

	async run(interaction) {
    if (!interaction.guild || !interaction.memberPermissions?.has("ManageChannels")) {
      await interaction.reply({ content: "Você precisa de Gerenciar canais para configurar o TempVoice.", flags: ["Ephemeral"] }); return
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
