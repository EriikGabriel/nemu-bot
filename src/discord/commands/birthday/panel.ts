import { birthdayPanel } from "@features/birthday/birthdayPanel.js";
import { canManage } from "@shared/commandAccess.js";
import { PermissionFlagsBits } from "discord.js";
import { command } from "./command.js";

command.subcommand({
	name: "panel",
	description:
		"Configura a mensagem, o canal e o cargo de aniversário — Apenas administradores",
	async run(interaction) {
		if (!interaction.guild || !canManage(interaction, "config")) {
			await interaction.reply({
				content:
					"Somente administradores e moderadores podem gerenciar aniversários.",
				flags: ["Ephemeral"],
			});
			return;
		}

		await interaction.deferReply({ flags: ["Ephemeral"] });
		await interaction.editReply(
			await birthdayPanel(interaction.guild.id, interaction.user.id, {
				administrator: interaction.memberPermissions?.has(
					PermissionFlagsBits.Administrator,
				),
			}),
		);
	},
});
