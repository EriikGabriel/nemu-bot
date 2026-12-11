import { ApplicationCommandOptionType } from "discord.js";
import {
	createSystemAlreadyDisabledContainer,
	createSystemDisabledContainer,
	createSystemNotFoundContainer,
} from "#components";
import { prisma } from "#database";
import group from "./group.js";

group.subcommand({
	name: "disable",
	description: "Desabilitar um sistema de canais temporários",
	options: [
		{
			name: "name",
			description: "Nome do sistema de canais temporários a ser desabilitado.",
			type: ApplicationCommandOptionType.String,
			required: true,
		},
	],

	async run(interaction) {
    if (!interaction.guild || !interaction.memberPermissions?.has("ManageChannels")) {
      await interaction.reply({ content: "Você precisa de Gerenciar canais para configurar o TempVoice.", flags: ["Ephemeral"] }); return
    }
		const { options, guild } = interaction;

		const systemName = options.getString("name", true);
		const system = await prisma.tempVoiceSystem.findUnique({
			where: { guildId_name: { guildId: guild.id, name: systemName } },
		});

		if (!system) {
			const container = createSystemNotFoundContainer(systemName);

			await interaction.reply({
				flags: ["IsComponentsV2", "Ephemeral"],
				components: [container],
			});
			return;
		}

		if (!system.enabled) {
			const container = createSystemAlreadyDisabledContainer(systemName);

			await interaction.reply({
				flags: ["IsComponentsV2", "Ephemeral"],
				components: [container],
			});
			return;
		}

		await prisma.tempVoiceSystem.update({
			where: {
				id: system.id,
			},
			data: {
				enabled: false,
			},
		});

		const container = createSystemDisabledContainer(systemName);

		await interaction.reply({
			flags: ["IsComponentsV2", "Ephemeral"],
			components: [container],
		});

		return;
	},
});
