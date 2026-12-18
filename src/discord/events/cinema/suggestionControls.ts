import { reviewCinemaSuggestion, suggestCinemaMovie } from "@features/cinema/suggestions.js";
import { cinemaMovieView } from "@features/cinema/ui/search.js";
import { cinemaCard } from "@features/cinema/ui/shared.js";
import { reviewView, suggestionsView } from "@features/cinema/ui/suggestions.js";
import { button, buttons } from "@shared/buttons.js";
import type { CinemaAction } from "./interaction.js";

export async function handleSuggestionAction({ interaction, guild, action, args, actionControl, isOrganizer, requireUser, requireOrganizer, respond }: CinemaAction) {
	if (action === "submit" && interaction.isModalSubmit()) {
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
	} else return false;

	return true;
}
