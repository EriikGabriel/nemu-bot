import { ActionRowBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";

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
