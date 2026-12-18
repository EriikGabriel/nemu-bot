import { button, buttons } from "@shared/buttons.js";
import { panelMenu } from "@shared/panels.js";
import { ButtonStyle, escapeMarkdown } from "discord.js";
import { movieDetails, searchMovies } from "../tmdb.js";
import { movieCard } from "./movieCard.js";
import { cinemaCard } from "./shared.js";

export async function batchSearchView(raw: string, userId: string) {
	const queries = [
		...new Set(
			raw
				.split(/\r?\n/)
				.map((query) => query.trim())
				.filter(Boolean),
		),
	];
	if (
		!queries.length ||
		queries.length > 10 ||
		queries.some((query) => query.length > 100)
	) {
		throw new Error(
			"Informe de 1 a 10 títulos ou IDs, com até 100 caracteres por linha.",
		);
	}
	const results = await Promise.all(
		queries.map(async (query) => {
			if (/^#\d+$/.test(query)) {
				const movie = await movieDetails(Number(query.slice(1)));
				return [{ id: movie.tmdbId, title: movie.title, year: movie.year }];
			}

			return (await searchMovies(query)).slice(0, 2).map((movie) => ({
				id: movie.id,
				title: movie.title,
				year: movie.release_date.slice(0, 4),
			}));
		}),
	);
	const options = [
		...new Map(
			results.flat().map((movie) => [
				movie.id,
				{
					label: `${movie.title} (${movie.year || "sem ano"})`.slice(0, 100),
					value: String(movie.id),
				},
			]),
		).values(),
	];
	if (!options.length)
		throw new Error("Não encontramos filmes para esses títulos.");
	const missing = queries.filter((_, index) => !results[index].length);
	const row = panelMenu(
		`cinema/batch-add/${userId}`,
		"Escolha os filmes para adicionar",
		options,
	);
	row.components[0].setMaxValues(Math.min(options.length, 10));
	return cinemaCard(
		"🎬 Adicionar filmes em lote",
		[
			"Confira os títulos e os anos. Os filmes selecionados serão adicionados à seleção privada.",
			missing.length
				? `Sem resultados para: ${missing.map((query) => escapeMarkdown(query)).join(", ")}.`
				: "",
		]
			.filter(Boolean)
			.join("\n"),
		[{ row }],
	);
}

export function cinemaMovieView(
	movie: Parameters<typeof movieCard>[0],
	notice: string,
	sections: NonNullable<Parameters<typeof cinemaCard>[2]> = [],
) {
	const { title, url, description, fields, image, footer } =
		movieCard(movie).data;
	const details = [
		notice,
		description,
		fields?.map((field) => `**${field.name}** · ${field.value}`).join("\n"),
		`[Ver no TMDB](${url})`,
		footer && `-# ${footer.text}`,
	]
		.filter(Boolean)
		.join("\n\n");
	return cinemaCard(
		escapeMarkdown(title ?? movie.title),
		details,
		sections,
		image
			? { url: image.url, description: `Cartaz de ${movie.title}` }
			: undefined,
	);
}

export function cinemaMoviePreview(
	movie: Parameters<typeof movieCard>[0],
	mode: "add" | "suggest",
	userId: string,
) {
	const label = mode === "add" ? "Adicionar à seleção" : "Indicar este filme";
	const notice =
		mode === "add"
			? "Confira o filme antes de incluí-lo na seleção privada."
			: "Confira o filme antes de enviar a indicação à organização.";
	return cinemaMovieView(movie, notice, [
		{
			row: buttons(
				button(
					`cinema/confirm/${mode}/${userId}/${movie.tmdbId}`,
					label,
					ButtonStyle.Primary,
				),
			),
		},
	]);
}

export async function cinemaSearchView(
	query: string,
	mode: "add" | "suggest",
	userId: string,
) {
	if (mode === "add" && /^#\d+$/.test(query.trim())) {
		return cinemaMoviePreview(
			await movieDetails(Number(query.trim().slice(1))),
			mode,
			userId,
		);
	}
	const movies = await searchMovies(query.trim());
	if (!movies.length)
		throw new Error(
			"Não encontramos esse título. Tente o nome original ou uma parte do nome.",
		);
	const options = movies.map((movie) => ({
		label:
			`${movie.title} (${movie.release_date.slice(0, 4) || "sem ano"})`.slice(
				0,
				100,
			),
		value: String(movie.id),
	}));
	return cinemaCard(
		"🔎 Resultados da busca",
		"Escolha a versão correta para conferir o cartaz.",
		[
			{
				row: panelMenu(
					`cinema/pick/${mode}/${userId}`,
					"Escolha o filme e confira o ano",
					options,
				),
			},
		],
	);
}
