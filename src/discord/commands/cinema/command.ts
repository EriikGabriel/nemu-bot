import { cinemaChannel } from "@features/cinema/channel.js";
import { withCinemaLock } from "@features/cinema/locks.js";
import { openModal, searchModal } from "@features/cinema/ui/forms.js";
import { cinemaPanel } from "@features/cinema/ui/panel.js";
import { cinemaSearchView } from "@features/cinema/ui/search.js";
import { privateMentions } from "@features/cinema/ui/shared.js";
import { suggestionsView } from "@features/cinema/ui/suggestions.js";
import { canManage } from "@shared/commandAccess.js";
import {
	ChannelType,
	type ChatInputCommandInteraction,
	type Guild,
	ApplicationCommandOptionType as Option,
} from "discord.js";
import { createCommand } from "#base";
import { prisma } from "#database";

const command = createCommand({
	name: "cinema",
	description: "Participar e organizar as noites de cinema",
	dmPermission: false,
});
const organizer = (interaction: ChatInputCommandInteraction) =>
	canManage(interaction, "cinema");

async function execute(
	interaction: ChatInputCommandInteraction,
	run: (guild: Guild) => Promise<void>,
	access: "cinema" | "config" | "member" = "cinema",
) {
	if (
		!interaction.guild ||
		(access !== "member" && !canManage(interaction, access))
	) {
		await interaction.reply({
			content:
				access === "config"
					? "Somente administradores e moderadores podem usar este comando."
					: "Seu cargo não permite organizar o cinema. Para indicar um filme, use /cinema suggest.",
			flags: ["Ephemeral"],
		});
		return;
	}

	await interaction.deferReply({ flags: ["Ephemeral"] });

	try {
		await withCinemaLock(interaction.guild.id, () => run(interaction.guild!));
	} catch (error) {
		console.error("[Cinema] Comando falhou:", error);
		await interaction.editReply({
			content:
				error instanceof Error && !("code" in error)
					? error.message
					: "Não foi possível concluir agora. Confira os canais e as permissões do bot e tente novamente.",
			allowedMentions: privateMentions,
		});
	}
}

async function showSearch(
	interaction: ChatInputCommandInteraction,
	mode: "add" | "suggest",
) {
	if (!interaction.guild || (mode === "add" && !organizer(interaction))) {
		await interaction.reply({
			content:
				"Somente a organização pode editar a seleção. Envie sua indicação com /cinema suggest.",
			flags: ["Ephemeral"],
		});
		return;
	}

	await interaction.showModal(searchModal(mode, interaction.user.id));
}

command.subcommand({
	name: "panel",
	description:
		"Abrir o painel privado de organização do cinema — Apenas administradores",
	async run(interaction) {
		await execute(
			interaction,
			async (guild) => {
				await interaction.editReply(
					await cinemaPanel(guild.id, interaction.user.id),
				);
			},
			"config",
		);
	},
});
command.subcommand({
	name: "setup",
	description:
		"Definir o canal público e a sala de voz do cinema — Apenas administradores",
	options: [
		{
			name: "channel",
			description: "Canal de texto para a votação e o filme em cartaz",
			type: Option.Channel,
			channelTypes: [ChannelType.GuildText],
			required: true,
		},
		{
			name: "voice",
			description: "Sala de voz para a sessão",
			type: Option.Channel,
			channelTypes: [ChannelType.GuildVoice],
		},
	],
	async run(interaction) {
		await execute(
			interaction,
			async (guild) => {
				if (
					await prisma.cinemaPoll.findFirst({
						where: {
							guildId: guild.id,
							OR: [
								{ status: { in: ["OPEN", "TIE", "NO_VOTES"] } },
								{ needsPublish: true },
							],
						},
					})
				) {
					throw new Error(
						"Finalize ou cancele a votação atual antes de alterar os canais. Se uma publicação falhou, sincronize o cartaz primeiro.",
					);
				}

				const channelId = interaction.options.getChannel("channel", true).id;
				await cinemaChannel(guild, channelId);
				const voiceChannelId =
					interaction.options.getChannel("voice")?.id ?? null;
				await prisma.cinemaSettings.upsert({
					where: { guildId: guild.id },
					create: { guildId: guild.id, channelId, voiceChannelId },
					update: { channelId, voiceChannelId },
				});
				await interaction.editReply({
					content:
						"🎬 **O cinema está pronto para os preparativos!**\nAbra /cinema panel para montar a seleção em particular. Os membros podem indicar filmes com /cinema suggest. Só a votação e o resultado aparecem no canal público.",
					allowedMentions: privateMentions,
				});
			},
			"config",
		);
	},
});
command.subcommand({
	name: "search",
	description:
		"Buscar um filme para conferir e adicionar à seleção privada — Apenas administradores",
	options: [
		{
			name: "query",
			description:
				"Título do filme ou #ID do TMDB; deixe vazio para abrir o formulário",
			type: Option.String,
			maxLength: 100,
		},
	],
	async run(interaction) {
		const query = interaction.options.getString("query");

		if (!query) {
			await showSearch(interaction, "add");
			return;
		}

		await execute(interaction, async () => {
			await interaction.editReply(
				await cinemaSearchView(query, "add", interaction.user.id),
			);
		});
	},
});
command.subcommand({
	name: "suggest",
	description: "Indicar um filme para a organização avaliar em particular",
	async run(interaction) {
		await showSearch(interaction, "suggest");
	},
});
command.subcommand({
	name: "suggestions",
	description: "Acompanhar suas indicações ou analisar a fila como organizador",
	async run(interaction) {
		await execute(
			interaction,
			async (guild) => {
				await interaction.editReply(
					await suggestionsView(
						guild.id,
						interaction.user.id,
						organizer(interaction),
					),
				);
			},
			"member",
		);
	},
});
command.subcommand({
	name: "open",
	description:
		"Preparar os horários e revisar a votação antes de publicar — Apenas administradores",
	async run(interaction) {
		if (!interaction.guild || !organizer(interaction)) {
			await interaction.reply({
				content:
					"Somente administradores, moderadores e responsáveis pelo cinema podem abrir uma votação.",
				flags: ["Ephemeral"],
			});
			return;
		}

		await interaction.showModal(openModal(interaction.user.id));
	},
});
