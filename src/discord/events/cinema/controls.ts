import { cinemaChannel } from "@features/cinema/channel.js";
import { withCinemaLock } from "@features/cinema/locks.js";
import { castCinemaVote } from "@features/cinema/polls.js";
import { batchSearchModal, openModal, searchModal, suggestionNoteModal } from "@features/cinema/ui/forms.js";
import { cinemaActionsId, cinemaCard, privateMentions } from "@features/cinema/ui/shared.js";
import { canManage } from "@shared/commandAccess.js";
import { type Interaction, type InteractionEditReplyOptions, MessageFlags, PermissionFlagsBits } from "discord.js";
import { createEvent } from "#base";
import { prisma } from "#database";
import { handlePollAction } from "./pollControls.js";
import { handleSelectionAction } from "./selectionControls.js";
import { handleSuggestionAction } from "./suggestionControls.js";

export async function handleCinemaInteraction(interaction: Interaction) {
	if (
		(!interaction.isButton() &&
			!interaction.isStringSelectMenu() &&
			!interaction.isModalSubmit()) ||
		!interaction.customId.startsWith("cinema/") ||
		!interaction.guild
	)
		return;

	const guild = interaction.guild;
	const menuAction =
		interaction.isStringSelectMenu() &&
		[cinemaActionsId, `${cinemaActionsId}/poll`].includes(interaction.customId);
	const [namespace, action, ...args] = (
		menuAction ? (interaction.values[0] ?? "") : interaction.customId
	).split("/");
	const actionControl = interaction.isButton() || menuAction;
	const publicVote = interaction.customId.startsWith("cinema/vote/");
	const isOrganizer = canManage(interaction, "cinema");
	const requireUser = (id: string) => {
		if (id !== interaction.user.id)
			throw new Error(
				"Este controle pertence a outra pessoa. Abra seu próprio painel com /cinema panel ou /cinema suggest.",
			);
	};
	const requireOrganizer = () => {
		if (!isOrganizer)
			throw new Error(
				"Somente a equipe autorizada pode organizar a seleção e as votações.",
			);
	};

	try {
		if (
			menuAction &&
			(namespace !== "cinema" ||
				!["manage", "queue", "decision"].includes(action))
		) {
			throw new Error("Controle inválido. Abra /cinema panel para continuar.");
		}

		// Formulários precisam ser a primeira resposta à interação.
		if (action === "suggest" && interaction.isButton()) {
			await interaction.showModal(searchModal("suggest", interaction.user.id));
			return;
		}

		if (action === "manage" && actionControl) {
			requireUser(args[1]);
			requireOrganizer();

			if (args[0] === "search") {
				await interaction.showModal(searchModal("add", interaction.user.id));
				return;
			}

			if (args[0] === "batch-search") {
				await interaction.showModal(batchSearchModal(interaction.user.id));
				return;
			}

			if (args[0] === "open") {
				await interaction.showModal(openModal(interaction.user.id));
				return;
			}
		}

		if (
			action === "confirm" &&
			interaction.isButton() &&
			args[0] === "suggest"
		) {
			requireUser(args[1]);
			await interaction.showModal(
				suggestionNoteModal(interaction.user.id, args[2]),
			);
			return;
		}

		// Reutiliza as mensagens privadas para que menus e prévias não acumulem respostas.
		if (
			interaction.isMessageComponent() &&
			interaction.message.flags.has(MessageFlags.Ephemeral) &&
			interaction.message.flags.has(MessageFlags.IsComponentsV2) &&
			!publicVote
		)
			await interaction.deferUpdate();
		else await interaction.deferReply({ flags: ["Ephemeral"] });

		const respond = async (payload: string | InteractionEditReplyOptions) => {
			await interaction.editReply(
				typeof payload === "string" ? cinemaCard("", payload) : payload,
			);
		};

		if (action === "vote" && interaction.isStringSelectMenu()) {
			if (interaction.user.bot) throw new Error("Apenas membros podem votar.");
			const poll = await prisma.cinemaPoll.findUnique({
				where: { id: args[0] },
				select: { channelId: true, guildId: true },
			});
			if (!poll || poll.guildId !== guild.id)
				throw new Error("Essa votação não pertence a este servidor.");
			const channel = await cinemaChannel(guild, poll.channelId);
			const member = await guild.members.fetch(interaction.user.id);
			if (!channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel))
				throw new Error(
					"Você precisa ter acesso ao canal para participar dessa votação.",
				);
			await castCinemaVote(
				guild.id,
				args[0],
				interaction.user.id,
				interaction.values[0],
			);
			await interaction.editReply({
				content:
					"🎟️ **Seu voto foi registrado!**\nSe mudar de ideia, escolha outro filme no mesmo menu antes do prazo. Apenas a última escolha conta.",
				allowedMentions: privateMentions,
			});
			return;
		}

		await withCinemaLock(guild.id, async () => {
			const control = {
				interaction, guild, action, args, actionControl, isOrganizer, requireUser, requireOrganizer, respond,
			};
			if (await handleSelectionAction(control)) return;
			if (await handleSuggestionAction(control)) return;
			if (await handlePollAction(control)) return;
			throw new Error(
				"Este controle não está mais disponível. Abra o painel novamente.",
			);
		});
	} catch (error) {
		console.error("[Cinema] Controle falhou:", error);
		const payload = {
			content:
				error instanceof Error && !("code" in error)
					? error.message
					: "Não foi possível concluir agora. Tente novamente; se o cartaz público não atualizou, a organização pode usar Reenviar cartaz em /cinema panel.",
			allowedMentions: privateMentions,
		};
		if (interaction.deferred || interaction.replied)
			await interaction.editReply(
				publicVote ? payload : cinemaCard("", payload.content),
			);
		else await interaction.reply({ ...payload, flags: ["Ephemeral"] });
	}
}

export default createEvent({
	name: "cinemaControls",
	event: "interactionCreate",
	run: handleCinemaInteraction,
});
