import { iconKey, readIcon } from "@shared/guildIcon.js";
import {
	saveFestivitySettings,
	syncFestivity,
	withFestivityLock,
} from "@features/festivity/festivity.js";
import { canManage } from "@shared/commandAccess.js";
import { ApplicationCommandOptionType } from "discord.js";
import { command } from "./command.js";

command.subcommand({
	name: "icon",
	description:
		"Define o ícone do servidor para dias de aniversário — Apenas administradores",
	options: [
		{
			name: "image_url",
			description: "Link direto da imagem no CDN do Discord",
			type: ApplicationCommandOptionType.String,
			required: true,
		},
	],
	async run(interaction) {
		const guild = interaction.guild;

		if (!guild || !canManage(interaction, "config")) {
			await interaction.reply({
				content:
					"Somente administração e moderação podem configurar o ícone de aniversário.",
				flags: ["Ephemeral"],
			});
			return;
		}

		await interaction.deferReply({ flags: ["Ephemeral"] });

		try {
			const birthdayImage = await readIcon(
				interaction.options.getString("image_url", true).trim(),
			);
			const result = await withFestivityLock(guild.id, async () => {
				await saveFestivitySettings(guild.id, {
					birthdayImage,
					birthdayKey: iconKey(birthdayImage),
				});
				return syncFestivity(guild);
			});
			await interaction.editReply(`Ícone de aniversário salvo. ${result}`);
		} catch (error) {
			console.error("[Birthday] Falha ao configurar ícone", error);
			await interaction.editReply(
				error instanceof Error && !("code" in error)
					? error.message
					: "Não foi possível configurar ou aplicar o ícone de aniversário.",
			);
		}
	},
});
