import {
	createCategorySelect,
	createDeleteDelayInput,
	createNameInput,
} from "@commands/tempvoice/system/helpers.js";
import { createSystemNotFoundContainer } from "@features/tempvoice/systemsContainer.js";
import { createModalFields } from "@magicyan/discord";
import { canManage } from "@shared/commandAccess.js";
import { ApplicationCommandOptionType } from "discord.js";
import { prisma } from "#database";
import group from "./group.js";

group.subcommand({
	name: "edit",
	description: "Editar um sistema de canais temporários — Apenas administradores",
	options: [
		{
			name: "name",
			autocomplete: true,
			description: "Nome do sistema de canais temporários a ser editado.",
			type: ApplicationCommandOptionType.String,
			required: true,
		},
	],

	async run(interaction) {
		if (!interaction.guild || !canManage(interaction, "config")) {
			await interaction.reply({
				content:
					"Somente administradores e moderadores podem configurar o TempVoice.",
				flags: ["Ephemeral"],
			});
			return;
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

		await interaction.showModal({
			title: "Editar canal de voz temporário",
			customId: `tempvoice/system/edit/${system.id}`,
			components: createModalFields(
				createNameInput(system.name),
				createCategorySelect(guild, system.categoryId),
				createDeleteDelayInput(system.deleteDelay?.toString()),
			),
		});

		return;
	},
});
