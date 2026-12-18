import { formatDuration, parseDuration } from "@lib/duration.js";
import { button, buttons } from "@shared/buttons.js";
import { panelMenu } from "@shared/panels.js";
import { ButtonStyle, escapeMarkdown } from "discord.js";
import { prisma } from "#database";
import { parseCinemaSession, votingResult } from "../cinemaRules.js";
import { latestCinemaPoll } from "../polls.js";
import { cinemaBallot, cinemaSelectionKey } from "../selection.js";
import { cinemaCard } from "./shared.js";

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

	const settings = await prisma.cinemaSettings.findUnique({ where: { guildId } });
	if (!settings)
		throw new Error(
			"Configure os canais com /cinema setup antes de abrir a votação.",
		);
	const { movies, ticket } = await cinemaBallot(prisma, guildId);
	const id = `cinema/publish/${userId}/${duration}/${session.getTime()}/${cinemaSelectionKey(movies, settings, ticket?.id)}/${Date.now() + 600000}`;
	const list = movies
		.map(
			(movie) =>
			`• ${escapeMarkdown(movie.title.slice(0, 100))} (${movie.year || "sem ano"})${movie.tmdbId === ticket?.movie.tmdbId ? " · 🎟️ Ingresso Dourado" : ""}`,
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
