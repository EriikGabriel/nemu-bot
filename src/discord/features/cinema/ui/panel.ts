import { panelMenu } from "@shared/panels.js";
import type { APISelectMenuOption } from "discord.js";
import { prisma } from "#database";
import { latestCinemaPoll } from "../polls.js";
import { cinemaActionsId, cinemaCard, manageOption } from "./shared.js";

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
				{ value: `cinema/queue/${userId}/0`, label: "Analisar indicações", emoji: { name: "📥" } },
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
