import {
	currentSidequest,
	sidequestRanking,
} from "@features/sidequest/sidequest.js";
import { boardCard, rankingCard } from "@features/sidequest/sidequestUI.js";
import {
	MessageFlags,
	ApplicationCommandOptionType as Option,
} from "discord.js";
import { createCommand } from "#base";
import { prisma } from "#database";

export const command = createCommand({
	name: "sidequest",
	description: "Veja os pedidos da Nemu, seu progresso ou o placar do servidor",
	dmPermission: false,
	options: [
		{
			name: "leaderboard",
			description: "Período do placar",
			type: Option.String,
			choices: [
				{ name: "Monthly", value: "month" },
				{ name: "Yearly", value: "year" },
			],
		},
	],
	async run(interaction) {
		const guild = interaction.guild;
		if (!guild) return;
		const period = interaction.options.getString("leaderboard");
		if (period === "month" || period === "year") {
			await interaction.deferReply();
			const now = new Date();
			await interaction.editReply(
				rankingCard(period, await sidequestRanking(guild.id, period, now), now),
			);
			return;
		}
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const board = await currentSidequest(guild.id);
		if (!board) {
			await interaction.editReply(
				"Ainda não há pedidos da Nemu nesta semana. O canal é definido com /sidequest-admin setup.",
			);
			return;
		}
		const progress = await prisma.sidequestProgress.findMany({
			where: { boardId: board.id, userId: interaction.user.id },
		});
		await interaction.editReply(boardCard(board, progress));
	},
});
