import { createSystemDeletedContainer } from "@features/tempvoice/systemsContainer.js";
import { canManage } from "@shared/commandAccess.js";
import { ApplicationCommandOptionType } from "discord.js";
import { prisma } from "#database";
import group from "./group.js";

group.subcommand({
	name: "delete",
	description:
		"Excluir um sistema sem salas temporárias ativas — Apenas administradores",
	options: [
		{
			name: "name",
			autocomplete: true,
			description: "Nome do sistema de canais temporários a ser deletado.",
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
			include: { _count: { select: { channels: true } } },
		});

		if (!system || system._count.channels) {
			await interaction.reply({
				content: system
					? "Desative o sistema e aguarde suas salas esvaziarem antes de excluí-lo."
					: "Sistema não encontrado.",
				flags: ["Ephemeral"],
			});
			return;
		}

		await prisma.tempVoiceSystem.delete({
			where: { guildId_name: { guildId: guild.id, name: systemName } },
		});

		const container = createSystemDeletedContainer(systemName);

		await interaction.reply({
			flags: ["IsComponentsV2", "Ephemeral"],
			components: [container],
		});

		return;
	},
});
