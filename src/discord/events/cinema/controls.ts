import {
	addCinemaMovie,
	addCinemaMovies,
	castCinemaVote,
	cinemaChannel,
	finishCinemaPoll,
	latestCinemaPoll,
	openCinemaPoll,
	publishCinemaPoll,
	removeCinemaMovies,
	reviewCinemaSuggestion,
	suggestCinemaMovie,
	withCinemaLock,
} from "@features/cinema/cinema.js";
import {
	batchRemovalView,
	batchSearchModal,
	batchSearchView,
	chooseView,
	cinemaActionsId,
	cinemaBatchIds,
	cinemaCard,
	cinemaMoviePreview,
	cinemaMovieView,
	cinemaPanel,
	cinemaSearchView,
	endConfirmation,
	openConfirmation,
	openModal,
	privateMentions,
	reviewView,
	searchModal,
	selectionActions,
	selectionView,
	suggestionNoteModal,
	suggestionsView,
} from "@features/cinema/cinemaUI.js";
import { movieDetails } from "@features/cinema/tmdb.js";
import { button, buttons } from "@shared/buttons.js";
import { canManage } from "@shared/commandAccess.js";
import {
	type Interaction,
	type InteractionEditReplyOptions,
	MessageFlags,
	PermissionFlagsBits,
} from "discord.js";
import { createEvent } from "#base";
import { prisma } from "#database";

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
			if (action === "search" && interaction.isModalSubmit()) {
				const [mode, userId] = args;
				requireUser(userId);
				if (mode !== "add" && mode !== "suggest")
					throw new Error("Busca inválida. Abra o formulário novamente.");
				if (mode === "add") requireOrganizer();
				if (
					!(await prisma.cinemaSettings.findUnique({
						where: { guildId: guild.id },
					}))
				)
					throw new Error(
						"O cinema ainda não foi configurado. Peça à organização para usar /cinema setup.",
					);
				await respond(
					await cinemaSearchView(
						interaction.fields.getTextInputValue("query"),
						mode,
						userId,
					),
				);
			} else if (action === "batch-search" && interaction.isModalSubmit()) {
				requireUser(args[0]);
				requireOrganizer();
				if (
					!(await prisma.cinemaSettings.findUnique({
						where: { guildId: guild.id },
					}))
				)
					throw new Error("Configure /cinema setup primeiro.");
				await respond(
					await batchSearchView(
						interaction.fields.getTextInputValue("queries"),
						interaction.user.id,
					),
				);
			} else if (action === "batch-add" && interaction.isStringSelectMenu()) {
				requireUser(args[0]);
				requireOrganizer();
				const movies = await addCinemaMovies(
					guild.id,
					cinemaBatchIds(interaction.values),
				);
				const notice = movies.length
					? movies.map((movie) => `• ${movie.title}`).join("\n")
					: "Os filmes escolhidos já estão na seleção.";
				await respond(
					cinemaCard("🎞️ Filmes incluídos na seleção privada", notice, [
						{ row: selectionActions(interaction.user.id) },
					]),
				);
			} else if (
				action === "batch-remove" &&
				interaction.isStringSelectMenu()
			) {
				requireUser(args[0]);
				requireOrganizer();
				await respond(
					await batchRemovalView(
						guild.id,
						interaction.user.id,
						cinemaBatchIds(interaction.values),
					),
				);
			} else if (action === "delete-batch" && interaction.isButton()) {
				requireUser(args[0]);
				requireOrganizer();
				const raw = args[1] ?? "";
				const token = Buffer.from(raw, "base64url");
				if (
					!/^[\w-]{6,54}$/.test(raw) ||
					!token.length ||
					token.length > 40 ||
					token.length % 4
				)
					throw new Error("Seleção de filmes inválida.");
				const ids = Array.from({ length: token.length / 4 }, (_, index) =>
					String(token.readUInt32BE(index * 4)),
				);
				const count = await removeCinemaMovies(guild.id, cinemaBatchIds(ids));
				await respond(
					cinemaCard(
						"🎞️ Remoção em lote",
						`${count} filme(s) removido(s) da seleção privada.`,
						[{ row: selectionActions(interaction.user.id) }],
					),
				);
			} else if (action === "pick" && interaction.isStringSelectMenu()) {
				const [mode, userId] = args;
				requireUser(userId);
				if (mode !== "add" && mode !== "suggest")
					throw new Error("Seleção inválida.");
				if (mode === "add") requireOrganizer();
				const movie = await movieDetails(Number(interaction.values[0]));
				await respond(cinemaMoviePreview(movie, mode, userId));
			} else if (
				(action === "confirm" && args[0] === "add" && interaction.isButton()) ||
				(action === "add" && interaction.isStringSelectMenu())
			) {
				const userId = action === "add" ? args[0] : args[1];
				requireUser(userId);
				requireOrganizer();
				const tmdbId = Number(
					action === "add" && interaction.isStringSelectMenu()
						? interaction.values[0]
						: args[2],
				);
				const movie = await addCinemaMovie(guild, tmdbId);
				await respond(
					cinemaMovieView(
						movie,
						"🎞️ **Filme incluído na seleção privada.**\nNada foi publicado no canal.",
						[{ row: selectionActions(userId) }],
					),
				);
			} else if (action === "submit" && interaction.isModalSubmit()) {
				requireUser(args[0]);
				const suggestion = await suggestCinemaMovie(
					guild.id,
					interaction.user.id,
					Number(args[1]),
					interaction.fields.getTextInputValue("note"),
				);
				await respond(
					cinemaMovieView(
						suggestion,
						"💌 **Indicação enviada à organização.**\nAcompanhe a resposta em /cinema suggestions.",
					),
				);
			} else if (action === "queue" && actionControl) {
				requireUser(args[0]);
				await respond(
					await suggestionsView(
						guild.id,
						interaction.user.id,
						isOrganizer,
						Number(args[1]),
					),
				);
			} else if (action === "review" && interaction.isStringSelectMenu()) {
				requireUser(args[0]);
				requireOrganizer();
				await respond(
					await reviewView(
						guild.id,
						interaction.values[0],
						interaction.user.id,
					),
				);
			} else if (action === "decision" && actionControl) {
				requireUser(args[0]);
				requireOrganizer();
				if (!["accept", "reject"].includes(args[2]))
					throw new Error("Decisão inválida.");
				await reviewCinemaSuggestion(
					guild.id,
					args[1],
					interaction.user.id,
					args[2] === "accept",
				);
				const notice =
					args[2] === "accept"
						? "✅ Indicação aceita na seleção privada para uma próxima votação."
						: "Indicação marcada como não selecionada. O membro pode acompanhar a resposta em /cinema suggestions.";
				await respond(
					cinemaCard("Indicação analisada", notice, [
						{
							row: buttons(
								button(
									`cinema/queue/${interaction.user.id}/0`,
									"Voltar à fila",
									undefined,
									"↩️",
								),
							),
						},
					]),
				);
			} else if (action === "selection" && interaction.isStringSelectMenu()) {
				requireUser(args[0]);
				requireOrganizer();
				const movie = await prisma.cinemaMovie.findUnique({
					where: {
						guildId_tmdbId: {
							guildId: guild.id,
							tmdbId: Number(interaction.values[0]),
						},
					},
				});
				if (!movie)
					throw new Error(
						"Esse filme já saiu da seleção. Atualize a lista para continuar.",
					);
				await respond(
					cinemaMovieView(
						movie,
						"Remover o filme afeta apenas votações futuras.",
						[
							{
								row: buttons(
									button(
										`cinema/manage/selection/${interaction.user.id}`,
										"Voltar à seleção",
										undefined,
										"↩️",
									),
									button(
										`cinema/remove/${interaction.user.id}/${movie.tmdbId}`,
										"Remover da seleção",
									),
								),
							},
						],
					),
				);
			} else if (action === "remove" && interaction.isButton()) {
				requireUser(args[0]);
				requireOrganizer();
				await prisma.cinemaMovie.deleteMany({
					where: { guildId: guild.id, tmdbId: Number(args[1]) },
				});
				await respond(await selectionView(guild.id, interaction.user.id));
			} else if (action === "open" && interaction.isModalSubmit()) {
				requireUser(args[0]);
				requireOrganizer();
				await respond(
					await openConfirmation(
						guild.id,
						interaction.user.id,
						interaction.fields.getTextInputValue("duration"),
						interaction.fields.fields.has("session")
							? interaction.fields.getTextInputValue("session")
							: `${interaction.fields.getTextInputValue("session_date").trim()} ${interaction.fields.getTextInputValue("session_time").trim()}`,
					),
				);
			} else if (action === "publish" && interaction.isButton()) {
				requireUser(args[0]);
				requireOrganizer();
				if (!Number.isFinite(Number(args[4])) || Number(args[4]) < Date.now())
					throw new Error(
						"Esta prévia expirou. Prepare a votação novamente pelo painel.",
					);
				const session = new Date(Number(args[2]));
				if (!Number.isFinite(session.getTime()))
					throw new Error("Data inválida. Prepare a votação novamente.");
				const poll = await openCinemaPoll(
					guild,
					Number(args[1]),
					session,
					args[3],
				);
				await publishCinemaPoll(guild, poll.id);
				await respond(
					"🍿 **As cortinas estão abertas!**\nA votação foi publicada no cinema. Os membros já podem escolher o filme pelo menu e indicar títulos para sessões futuras pelo botão do cartaz.",
				);
			} else if (action === "end" && interaction.isButton()) {
				requireUser(args[0]);
				requireOrganizer();
				if (!["close", "cancel"].includes(args[2]))
					throw new Error("Ação inválida.");
				const latest = await latestCinemaPoll(guild.id);
				if (latest?.id !== args[1])
					throw new Error(
						"A votação mudou. Abra o painel novamente antes de confirmar.",
					);
				const result = await finishCinemaPoll(
					guild.id,
					args[1],
					undefined,
					args[2] === "cancel",
				);
				await publishCinemaPoll(guild, args[1]);
				await respond(
					result.status === "TIE" || result.status === "NO_VOTES"
						? await chooseView(guild.id, interaction.user.id)
						: "Cartaz atualizado. A votação foi encerrada.",
				);
			} else if (action === "choose" && interaction.isStringSelectMenu()) {
				requireUser(args[0]);
				requireOrganizer();
				const latest = await latestCinemaPoll(guild.id);
				if (latest?.id !== args[1])
					throw new Error(
						"Esta votação não é mais a atual. Abra o painel novamente.",
					);
				await finishCinemaPoll(
					guild.id,
					args[1],
					Number(interaction.values[0]),
				);
				await publishCinemaPoll(guild, args[1]);
				await respond(
					"🎬 **O filme da sessão foi escolhido!**\nO cartaz do vencedor já está fixado no cinema.",
				);
			} else if (action === "manage" && actionControl) {
				requireUser(args[1]);
				requireOrganizer();

				switch (args[0]) {
					case "selection":
						await respond(await selectionView(guild.id, interaction.user.id));
						break;
					case "batch-remove":
						await respond(
							await batchRemovalView(guild.id, interaction.user.id),
						);
						break;
					case "status":
						await respond(await cinemaPanel(guild.id, interaction.user.id));
						break;
					case "choose":
						await respond(await chooseView(guild.id, interaction.user.id));
						break;
					case "close":
					case "cancel":
						await respond(
							await endConfirmation(guild.id, interaction.user.id, args[0]),
						);
						break;
					case "sync": {
						const poll = await latestCinemaPoll(guild.id);
						if (!poll)
							throw new Error(
								"Nenhuma votação publicada ainda. Prepare a primeira pelo painel.",
							);
						await publishCinemaPoll(guild, poll.id);
						await respond(
							"Cartaz sincronizado. A situação atual também aparece em /cinema panel.",
						);
						break;
					}
					default:
						throw new Error(
							"Controle inválido. Abra /cinema panel para continuar.",
						);
				}
			} else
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
