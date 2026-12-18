import { addCinemaMovie, addCinemaMovies, removeCinemaMovies } from "@features/cinema/selection.js";
import { batchSearchView, cinemaMoviePreview, cinemaMovieView, cinemaSearchView } from "@features/cinema/ui/search.js";
import { batchRemovalView, cinemaBatchIds, selectionActions, selectionView } from "@features/cinema/ui/selection.js";
import { cinemaCard } from "@features/cinema/ui/shared.js";
import { movieDetails } from "@features/cinema/tmdb.js";
import { button, buttons } from "@shared/buttons.js";
import { prisma } from "#database";
import type { CinemaAction } from "./interaction.js";

export async function handleSelectionAction({ interaction, guild, action, args, requireUser, requireOrganizer, respond }: CinemaAction) {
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
	} else return false;

	return true;
}
