import { canManage } from "@shared/commandAccess.js";
import { ApplicationCommandOptionType as Option } from "discord.js";
import { prisma } from "#database";
import group from "./group.js";

group.subcommand({
	name: "state",
	description: "Ativar ou desativar um sistema de salas — Apenas administradores",
	options: [
		{
			name: "system",
			description: "Sistema de salas",
			type: Option.String,
			required: true,
			autocomplete: true,
		},
		{
			name: "enabled",
			description: "Ativar o sistema?",
			type: Option.Boolean,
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

		const name = interaction.options.getString("system", true);
		const enabled = interaction.options.getBoolean("enabled", true);
		const result = await prisma.tempVoiceSystem.updateMany({
			where: { guildId: interaction.guild.id, name },
			data: { enabled },
		});
		await interaction.reply({
			content: result.count
				? `Sistema **${name}** ${enabled ? "ativado" : "desativado"}.`
				: "Sistema não encontrado neste servidor.",
			allowedMentions: { parse: [] },
			flags: ["Ephemeral"],
		});
	},
});
