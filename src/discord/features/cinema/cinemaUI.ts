import {
	ActionRowBuilder,
	type APISelectMenuOption,
	ButtonStyle,
	escapeMarkdown,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyle,
} from "discord.js";
import { prisma } from "#database";
import { formatDuration, parseDuration } from "@lib/duration.js";
import { button, buttons } from "@shared/buttons.js";
import { panelCard, panelMenu } from "@shared/panels.js";
import { cinemaSelectionKey, latestCinemaPoll, movieCard } from "./cinema.js";
import { parseCinemaSession, votingResult } from "./cinemaRules.js";
import { movieDetails, searchMovies } from "./tmdb.js";

export const privateMentions = { parse: [] as never[] };
export const cinemaActionsId = "cinema/actions";
export const cinemaCard = panelCard.bind(null, 0x9b2035);

function manageOption(
	userId: string,
	action: string,
	label: string,
	emoji: string,
) {
	return {
		value: `cinema/manage/${action}/${userId}`,
		label,
		emoji: { name: emoji },
	};
}

function queueOption(
	userId: string,
	page: number,
	label: string,
	emoji: string,
) {
	return {
		value: `cinema/queue/${userId}/${page}`,
		label,
		emoji: { name: emoji },
	};
}

export function selectionActions(userId: string) {
	return panelMenu(cinemaActionsId, "Ações da seleção", [
		manageOption(userId, "search", "Buscar filme", "🔎"),
		manageOption(userId, "selection", "Ver seleção", "🎬"),
	]);
}

export function searchModal(mode: "add" | "suggest", userId: string) {
	return new ModalBuilder()
		.setCustomId(`cinema/search/${mode}/${userId}`)
		.setTitle(
			mode === "add" ? "Buscar para a seleção" : "Qual filme você indica?",
		)
		.addComponents(
			new ActionRowBuilder<TextInputBuilder>().addComponents(
				new TextInputBuilder()
					.setCustomId("query")
					.setLabel(mode === "add" ? "Título ou #ID do TMDB" : "Nome do filme")
					.setPlaceholder(
						mode === "add"
							? "Ex.: Interestelar ou #157336"
							: "Ex.: Interestelar",
					)
					.setStyle(TextInputStyle.Short)
					.setRequired(true)
					.setMaxLength(100),
			),
		);
}

export function batchSearchModal(userId: string) {
	const input = new TextInputBuilder()
		.setCustomId("queries")
		.setLabel("Um título ou #ID do TMDB por linha")
		.setPlaceholder("Matrix\n#157336\nA Chegada")
		.setStyle(TextInputStyle.Paragraph)
		.setRequired(true)
		.setMaxLength(1000);
	return new ModalBuilder()
		.setCustomId(`cinema/batch-search/${userId}`)
		.setTitle("Buscar filmes em lote")
		.addComponents(
			new ActionRowBuilder<TextInputBuilder>().addComponents(input),
		);
}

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

export function openModal(userId: string) {
	return new ModalBuilder()
		.setCustomId(`cinema/open/${userId}`)
		.setTitle("Preparar a votação")
		.addComponents(
			new ActionRowBuilder<TextInputBuilder>().addComponents(
				new TextInputBuilder()
					.setCustomId("duration")
					.setLabel("Duração da votação (até 7 dias)")
					.setPlaceholder("Ex.: 2h 30min ou 1 dia")
					.setValue("1 dia")
					.setStyle(TextInputStyle.Short)
					.setRequired(true),
			),
			new ActionRowBuilder<TextInputBuilder>().addComponents(
				new TextInputBuilder()
					.setCustomId("session_date")
					.setLabel("Data da sessão (DD/MM/AAAA)")
					.setPlaceholder("Ex.: 20/01/2027")
					.setStyle(TextInputStyle.Short)
					.setRequired(true),
			),
			new ActionRowBuilder<TextInputBuilder>().addComponents(
				new TextInputBuilder()
					.setCustomId("session_time")
					.setLabel("Horário da sessão (São Paulo)")
					.setPlaceholder("Ex.: 20:30")
					.setStyle(TextInputStyle.Short)
					.setRequired(true),
			),
		);
}

export function suggestionNoteModal(userId: string, movieId: string) {
	return new ModalBuilder()
		.setCustomId(`cinema/submit/${userId}/${movieId}`)
		.setTitle("Enviar sua indicação")
		.addComponents(
			new ActionRowBuilder<TextInputBuilder>().addComponents(
				new TextInputBuilder()
					.setCustomId("note")
					.setLabel("Por que vale uma sessão? (opcional)")
					.setPlaceholder(
						"Sem spoilers! Conte o que torna esse filme especial.",
					)
					.setStyle(TextInputStyle.Paragraph)
					.setMaxLength(500)
					.setRequired(false),
			),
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

export async function cinemaPanel(guildId: string, userId: string) {
	const [settings, count, pending, poll] = await Promise.all([
		prisma.cinemaSettings.findUnique({ where: { guildId } }),
		prisma.cinemaMovie.count({ where: { guildId } }),
		prisma.cinemaSuggestion.count({ where: { guildId, status: "PENDING" } }),
		latestCinemaPoll(guildId),
	]);
	const labels: Record<string, string> = {
		OPEN: "Votação aberta",
		TIE: "Aguardando desempate",
		NO_VOTES: "Aguardando sua escolha",
		CLOSED: "Filme escolhido",
		CANCELLED: "Votação cancelada",
	};
	const body = [
		settings
			? `**Onde acontece** · <#${settings.channelId}>${settings.voiceChannelId ? ` · <#${settings.voiceChannelId}>` : ""}`
			: "Configure os canais com /cinema setup.",
		`**Seleção** · ${count}/10 filmes · **Indicações** · ${pending} aguardando análise`,
		`**Última votação** · ${poll ? `${labels[poll.status]} · sessão <t:${Math.floor(poll.sessionAt.getTime() / 1000)}:F>` : "Nenhuma votação preparada ainda."}`,
	].join("\n");
	const sections = [];

	if (settings) {
		sections.push({
			heading: "Seleção e indicações",
			row: panelMenu(cinemaActionsId, "Organizar os filmes", [
				manageOption(userId, "search", "Buscar filme", "🔎"),
				manageOption(userId, "batch-search", "Adicionar filmes em lote", "📥"),
				manageOption(userId, "selection", "Ver seleção", "🎬"),
				...(count
					? [
							manageOption(
								userId,
								"batch-remove",
								"Remover filmes em lote",
								"🗑️",
							),
						]
					: []),
				queueOption(userId, 0, "Analisar indicações", "📥"),
			]),
		});
	}

	const actions: APISelectMenuOption[] = [];
	const unresolved = poll && ["OPEN", "TIE", "NO_VOTES"].includes(poll.status);
	if (settings && count >= 2 && !unresolved && !poll?.needsPublish)
		actions.push(manageOption(userId, "open", "Preparar votação", "🗳️"));
	if (poll?.status === "OPEN")
		actions.push(manageOption(userId, "close", "Encerrar votação", "🏁"));
	if (poll?.status === "TIE" || poll?.status === "NO_VOTES")
		actions.push(manageOption(userId, "choose", "Escolher vencedor", "🏆"));
	if (unresolved)
		actions.push(manageOption(userId, "cancel", "Cancelar votação", "✖️"));
	if (poll?.needsPublish)
		actions.push(manageOption(userId, "sync", "Reenviar cartaz", "🔄"));

	if (actions.length)
		sections.push({
			heading: "Votação",
			row: panelMenu(`${cinemaActionsId}/poll`, "Gerenciar votação", actions),
		});

	return cinemaCard("🎬 Bastidores do cinema", body, sections);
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

export async function openConfirmation(
	guildId: string,
	userId: string,
	rawDuration: string,
	rawSession: string,
) {
	const seconds = parseDuration(rawDuration, 60);
	const duration = (seconds ?? 0) / 60;
	if (!Number.isInteger(duration) || duration < 1 || duration > 10080)
		throw new Error(
			"Use uma duração de 1 minuto a 7 dias, por exemplo 2h 30min ou 1 dia.",
		);
	const session = parseCinemaSession(rawSession.trim());

	if (session.getTime() <= Date.now() + duration * 60000)
		throw new Error(
			"A sessão precisa acontecer depois do fim da votação. Abra o formulário e ajuste os horários.",
		);

	const [settings, movies] = await Promise.all([
		prisma.cinemaSettings.findUnique({ where: { guildId } }),
		prisma.cinemaMovie.findMany({
			where: { guildId },
			orderBy: { title: "asc" },
		}),
	]);
	if (!settings)
		throw new Error(
			"Configure os canais com /cinema setup antes de abrir a votação.",
		);
	if (movies.length < 2)
		throw new Error(
			"Adicione pelo menos dois filmes à seleção antes de abrir a votação.",
		);
	const id = `cinema/publish/${userId}/${duration}/${session.getTime()}/${cinemaSelectionKey(movies, settings)}/${Date.now() + 600000}`;
	const list = movies
		.map(
			(movie) =>
				`• ${escapeMarkdown(movie.title.slice(0, 100))} (${movie.year || "sem ano"})`,
		)
		.join("\n");
	return cinemaCard(
		"🍿 Revisar votação",
		[
			`Canal · <#${settings.channelId}>`,
			`Prazo · **${formatDuration(duration * 60)} a partir da confirmação**`,
			`Sessão · <t:${Math.floor(session.getTime() / 1000)}:F>`,
			`\n**Filmes na votação**\n${list}`,
			"\nEsta prévia expira em 10 minutos.",
		].join("\n"),
		[{ row: buttons(button(id, "Publicar votação", ButtonStyle.Success)) }],
	);
}

export async function suggestionsView(
	guildId: string,
	userId: string,
	organizer: boolean,
	page = 0,
) {
	const safePage = Math.max(
		0,
		Math.min(100, Number.isInteger(page) ? page : 0),
	);
	const where = organizer
		? { guildId, status: "PENDING" }
		: { guildId, userId };
	const [items, total] = await Promise.all([
		prisma.cinemaSuggestion.findMany({
			where,
			orderBy: { createdAt: "asc" },
			skip: safePage * 10,
			take: 10,
		}),
		prisma.cinemaSuggestion.count({ where }),
	]);
	const labels: Record<string, string> = {
		PENDING: "Aguardando análise",
		ACCEPTED: "Aceita na seleção",
		REJECTED: "Não selecionada",
	};
	const sections = [];

	if (organizer && items.length)
		sections.push({
			row: panelMenu(
				`cinema/review/${userId}/${safePage}`,
				"Escolha uma indicação",
				items.map((item) => ({
					label: `${item.title} (${item.year || "sem ano"})`.slice(0, 100),
					value: item.id,
				})),
			),
		});

	const navigation = [];
	if (safePage > 0)
		navigation.push(
			button(
				`cinema/queue/${userId}/${safePage - 1}`,
				"Anterior",
				undefined,
				"⬅️",
			),
		);
	if ((safePage + 1) * 10 < total)
		navigation.push(
			button(
				`cinema/queue/${userId}/${safePage + 1}`,
				"Próxima",
				undefined,
				"➡️",
			),
		);
	if (organizer)
		navigation.push(
			button(
				`cinema/manage/status/${userId}`,
				"Voltar ao painel",
				undefined,
				"↩️",
			),
		);
	const list = items
		.map(
			(item) =>
				`• ${escapeMarkdown(item.title.slice(0, 100))} (${item.year || "sem ano"})${organizer ? "" : ` — ${labels[item.status]}`}`,
		)
		.join("\n");
	return cinemaCard(
		organizer ? "📬 Indicações para analisar" : "💌 Suas indicações",
		`${list || "Nenhuma indicação por aqui ainda."}\n\n-# Página ${safePage + 1} · ${total} indicação(ões)`,
		navigation.length
			? [...sections, { row: buttons(...navigation) }]
			: sections,
	);
}

export async function reviewView(
	guildId: string,
	suggestionId: string,
	userId: string,
) {
	const item = await prisma.cinemaSuggestion.findUnique({
		where: { id: suggestionId },
	});
	if (!item || item.guildId !== guildId || item.status !== "PENDING")
		throw new Error(
			"Essa indicação não está mais na fila. Atualize a lista para continuar.",
		);
	const id = `cinema/decision/${userId}/${item.id}`;
	return cinemaMovieView(
		item,
		`Indicada por <@${item.userId}>\n${item.note ? `**Por que assistir?**\n${item.note}` : "O membro enviou a indicação sem comentário."}`,
		[
			{
				row: panelMenu(cinemaActionsId, "Analisar indicação", [
					{
						value: `${id}/accept`,
						label: "Aceitar na seleção",
						emoji: { name: "✅" },
					},
					{
						value: `${id}/reject`,
						label: "Não selecionar",
						emoji: { name: "✖️" },
					},
				]),
			},
			{
				row: buttons(
					button(
						`cinema/manage/status/${userId}`,
						"Voltar ao painel",
						undefined,
						"↩️",
					),
				),
			},
		],
	);
}

export async function endConfirmation(
	guildId: string,
	userId: string,
	action: "close" | "cancel",
) {
	const poll = await latestCinemaPoll(guildId);
	if (!poll || !["OPEN", "TIE", "NO_VOTES"].includes(poll.status))
		throw new Error("Não há votação pendente para essa ação.");
	const closing = action === "close";
	return cinemaCard(
		closing ? "Encerrar a votação agora?" : "Cancelar esta votação?",
		closing
			? "Os votos serão apurados e o resultado será publicado no cinema. Em caso de empate ou ausência de votos, você poderá escolher o filme depois."
			: "Ninguém poderá votar nela novamente. O cartaz vencedor anterior continua em destaque.",
		[
			{
				row: buttons(
					button(
						`cinema/end/${userId}/${poll.id}/${action}`,
						closing ? "Encerrar e apurar" : "Confirmar cancelamento",
						ButtonStyle.Danger,
					),
				),
			},
		],
	);
}

export async function chooseView(guildId: string, userId: string) {
	const poll = await latestCinemaPoll(guildId);
	if (!poll || !["TIE", "NO_VOTES"].includes(poll.status))
		throw new Error(
			"A escolha manual só está disponível após um empate ou uma votação sem votos.",
		);
	const result = votingResult(
		poll.options.map((option) => option.id),
		poll.votes,
	);
	const candidates =
		poll.status === "TIE"
			? poll.options.filter((option) => result.leaders.includes(option.id))
			: poll.options;
	return cinemaCard(
		"🎬 Escolha o filme da sessão",
		"Ao escolher, o cartaz do vencedor será publicado e fixado no cinema.",
		[
			{
				row: panelMenu(
					`cinema/choose/${userId}/${poll.id}`,
					"Escolher o filme vencedor",
					candidates.map((option) => ({
						label: `${option.title} (${option.year || "sem ano"})`.slice(
							0,
							100,
						),
						value: String(option.tmdbId),
					})),
				),
			},
		],
	);
}
