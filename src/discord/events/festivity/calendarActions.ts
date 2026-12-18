import { saveFestivity, saveFestivitySettings, syncFestivity } from "@features/festivity/festivity.js";
import { calendarPanel, festivityCard, festivityPreview } from "@features/festivity/festivityUI.js";
import { button, buttons } from "@shared/buttons.js";
import { ButtonStyle, escapeMarkdown, type InteractionEditReplyOptions } from "discord.js";
import { prisma } from "#database";
import type { FestivityAction } from "./interaction.js";

export async function updateFestivityPanel(
	{ interaction, guild, owner, control, action, argument, viaMenu }: FestivityAction,
	show: (payload: InteractionEditReplyOptions) => Promise<unknown>,
) {
	if (
		action === "page" ||
		action === "edit-list" ||
		action === "remove-list"
	) {
		await show(
			await calendarPanel(
				guild.id,
				owner,
				Number(argument) || 0,
				undefined,
				action === "page" ? "view" : action,
			),
		);
		return;
	}

	if (action === "sync" || action === "restore") {
		if (action === "restore")
			await prisma.festivitySettings.updateMany({
				where: { guildId: guild.id },
				data: { previewUntil: null, previewImage: null, previewName: null },
			});

		const notice = await syncFestivity(guild);
		await show(await calendarPanel(guild.id, owner, 0, notice));
		return;
	}

	if (action === "remove-default" && viaMenu) {
		await show(
			festivityCard(
				"Remover o ícone padrão?",
				"O servidor ficará sem ícone quando nenhum evento estiver ativo.",
				[
					{
						row: buttons(
							button(
								`festivity/${owner}/page/0`,
								"Voltar ao calendário",
								undefined,
								"↩️",
							),
							button(
								`festivity/${owner}/confirm-remove-default`,
								"Confirmar remoção",
								ButtonStyle.Danger,
							),
						),
					},
				],
			),
		);
		return;
	}

	if (action === "confirm-remove-default" && interaction.isButton()) {
		await saveFestivitySettings(guild.id, {
			defaultImage: null,
			defaultKey: null,
		});
		const result = await syncFestivity(guild);
		await show(
			await calendarPanel(
				guild.id,
				owner,
				0,
				`Ícone padrão removido. ${result}`,
			),
		);
		return;
	}

	if (
		(action === "save-edit" || action === "save-create") &&
		interaction.isModalSubmit()
	) {
		if (action === "save-edit" && !argument)
			throw new Error("Selecione uma festividade no painel.");
		const read = (key: string) => interaction.fields.getTextInputValue(key);
		const item = await saveFestivity(
			guild,
			{
				name: read("name"),
				start: read("start"),
				end: read("end"),
				serverName: read("server_name"),
				imageUrl: read("image_url"),
			},
			action === "save-create" ? { createOnly: true } : { id: argument },
		);
		const result = await syncFestivity(guild);
		const verb = action === "save-create" ? "cadastrada" : "atualizada";
		await show(
			await calendarPanel(
				guild.id,
				owner,
				0,
				`**${escapeMarkdown(item.name)}** ${verb}. ${result}`,
			),
		);
		return;
	}

	const id =
		(control === "select" || control === "remove-select") &&
		interaction.isStringSelectMenu()
			? interaction.values[0]
			: argument;
	if (!id) throw new Error("Selecione uma festividade no painel.");
	const where = { id, guildId: guild.id };
	const item = await prisma.festivity.findFirst({ where });
	if (!item)
		throw new Error(
			"Essa festividade já foi removida. Abra /festivity panel.",
		);

	if (action === "select" || action === "preview") {
		await show(festivityPreview(item, owner));
	} else if (action === "remove" || action === "remove-select") {
		await show(
			festivityCard(
				"Remover festividade",
				`Remover **${escapeMarkdown(item.name)}** do calendário anual?`,
				[
					{
						row: buttons(
							button(
								`festivity/${owner}/preview/${id}`,
								"Voltar à prévia",
								undefined,
								"↩️",
							),
							button(
								`festivity/${owner}/delete/${id}`,
								"Confirmar remoção",
								ButtonStyle.Danger,
							),
						),
					},
				],
			),
		);
	} else if (action === "delete" && interaction.isButton()) {
		await prisma.festivity.deleteMany({ where });
		const result = await syncFestivity(guild);
		await show(
			await calendarPanel(
				guild.id,
				owner,
				0,
				`Festividade removida. ${result}`,
			),
		);
	} else if (
		action === "test" ||
		(action === "apply" && interaction.isModalSubmit())
	) {
		const minutes = interaction.isModalSubmit()
			? Number(interaction.fields.getTextInputValue("minutes"))
			: 2;
		if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30)
			throw new Error("Informe uma duração entre 1 e 30 minutos.");
		await saveFestivitySettings(guild.id, {
			previewImage: item.image,
			previewName: item.serverName ?? null,
			previewUntil: new Date(Date.now() + minutes * 60000),
		});
		const result = await syncFestivity(guild);
		await show(
			await calendarPanel(
				guild.id,
				owner,
				0,
				`Teste configurado por ${minutes} min. ${result}`,
			),
		);
	} else throw new Error("Abra um novo painel com /festivity panel.");
}
