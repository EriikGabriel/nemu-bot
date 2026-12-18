import { button, buttons } from "@shared/buttons.js";
import { panelMenu } from "@shared/panels.js";
import { escapeMarkdown } from "discord.js";
import { prisma } from "#database";
import { cinemaMovieView } from "./search.js";
import { cinemaActionsId, cinemaCard } from "./shared.js";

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
