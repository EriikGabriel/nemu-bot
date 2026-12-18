import { button, buttons } from "@shared/buttons.js";
import { panelMenu } from "@shared/panels.js";
import { ButtonStyle, escapeMarkdown } from "discord.js";
import { prisma } from "#database";
import { cinemaActionsId, cinemaCard, manageOption } from "./shared.js";

export function selectionActions(userId: string) {
	return panelMenu(cinemaActionsId, "Ações da seleção", [
		manageOption(userId, "search", "Buscar filme", "🔎"),
		manageOption(userId, "selection", "Ver seleção", "🎬"),
	]);
}

export function cinemaBatchIds(values: string[]) {
	const ids = [
		...new Set(
			values.map((value) => (/^\d{1,10}$/.test(value) ? Number(value) : NaN)),
		),
	];

	if (
		!ids.length ||
		ids.length > 10 ||
		ids.some((id) => !Number.isInteger(id) || id < 1 || id > 2147483647)
	) {
		throw new Error("Seleção de filmes inválida.");
	}

	return ids;
}

export async function batchRemovalView(
	guildId: string,
	userId: string,
	selected?: number[],
) {
	const movies = await prisma.cinemaMovie.findMany({
		where: { guildId, tmdbId: selected ? { in: selected } : undefined },
		orderBy: { title: "asc" },
		select: { title: true, year: true, tmdbId: true },
	});
	if (!movies.length)
		throw new Error("Não há filmes disponíveis para remover da seleção.");

	if (selected) {
		// Os IDs inteiros compactados mantêm a confirmação abaixo do limite de 100 caracteres.
		const token = Buffer.alloc(movies.length * 4);
		movies.forEach((movie, index) =>
			token.writeUInt32BE(movie.tmdbId, index * 4),
		);
		const list = movies
			.map((movie) => `• ${escapeMarkdown(movie.title)}`)
			.join("\n");
		return cinemaCard("Remover filmes da seleção?", list, [
			{
				row: buttons(
					button(
						`cinema/delete-batch/${userId}/${token.toString("base64url")}`,
						"Confirmar remoção",
						ButtonStyle.Danger,
					),
				),
			},
		]);
	}

	const row = panelMenu(
		`cinema/batch-remove/${userId}`,
		"Selecione os filmes para remover",
		movies.map((movie) => ({
			label: `${movie.title} (${movie.year || "sem ano"})`.slice(0, 100),
			value: String(movie.tmdbId),
		})),
	);
	row.components[0].setMaxValues(movies.length);
	return cinemaCard(
		"Remover filmes em lote",
		"Escolha os filmes e confira o lote antes de confirmar.",
		[{ row }],
	);
}

export async function selectionView(guildId: string, userId: string) {
	const movies = await prisma.cinemaMovie.findMany({
		where: { guildId },
		orderBy: { title: "asc" },
	});
	const sections = [];

	if (movies.length)
		sections.push({
			row: panelMenu(
				`cinema/selection/${userId}`,
				"Conferir um filme da seleção",
				movies.map((movie) => ({
					label: `${movie.title} (${movie.year || "sem ano"})`.slice(0, 100),
					value: String(movie.tmdbId),
				})),
			),
		});

	sections.push({
		row: panelMenu(cinemaActionsId, "Ações da seleção", [
			manageOption(userId, "search", "Buscar filme", "🔎"),
			manageOption(userId, "batch-search", "Adicionar filmes em lote", "📥"),
			...(movies.length
				? [manageOption(userId, "batch-remove", "Remover filmes em lote", "🗑️")]
				: []),
		]),
	});
	sections.push({
		row: buttons(
			button(
				`cinema/manage/status/${userId}`,
				"Voltar ao painel",
				undefined,
				"↩️",
			),
		),
	});
	const list = movies
		.map(
			(movie) =>
				`• ${escapeMarkdown(movie.title.slice(0, 100))} (${movie.year || "sem ano"})`,
		)
		.join("\n");
	return cinemaCard(
		`🎞️ Sua seleção · ${movies.length}/10 filmes`,
		list || "Busque um filme ou aceite uma indicação dos membros para começar.",
		sections,
	);
}
