import {
	createNoSystemsFoundContainer,
	createSystemListContainer,
} from "@features/tempvoice/systemsContainer.js";
import { formatDuration } from "@lib/duration.js";
import { brBuilder } from "@lib/text.js";
import { canManage } from "@shared/commandAccess.js";
import { prisma } from "#database";
import group from "./group.js";

group.subcommand({
	name: "list",
	description:
		"Listar todos os sistemas de canais temporários — Apenas administradores",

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

		const systems = await prisma.tempVoiceSystem.findMany({
			where: {
				guildId: guild.id,
			},
			orderBy: {
				createdAt: "asc",
			},
		});

		if (systems.length === 0) {
			const container = createNoSystemsFoundContainer();

			await interaction.reply({
				flags: ["IsComponentsV2", "Ephemeral"],
				components: [container],
			});
			return;
		}

		const systemsInfo = systems
			.map((system, index) => {
				const status = system.enabled ? "✅ Ativo" : "❌ Inativo";
				const category = guild.channels.cache.get(system.categoryId);
				const categoryName = category?.name || "Categoria não encontrada";
				const separator =
					index < systems.length - 1 ? "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━" : "";

				return brBuilder(
					`**${system.name}**:  ${status}`,
					`└📁 Categoria: ${categoryName}`,
					`└⏱️ Exclusão após esvaziar: ${formatDuration(system.deleteDelay)}`,
					separator,
				);
			})
			.join("\n");

		const embed = createSystemListContainer(systemsInfo, systems.length);

		await interaction.reply({
			embeds: [embed],
			flags: ["Ephemeral"],
		});

		return;
	},
});
