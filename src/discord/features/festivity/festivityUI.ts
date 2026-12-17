import {
	ActionRowBuilder,
	type APISelectMenuOption,
	escapeMarkdown,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyle,
} from "discord.js";
import { prisma } from "#database";
import { button, buttons } from "@shared/buttons.js";
import { panelCard, panelMenu } from "@shared/panels.js";
import { formatAnnualDate } from "./festivityCalendar.js";

export const festivityCard = panelCard.bind(null, 0x437854);

type CalendarMode = "view" | "edit-list" | "remove-list";

export function festivityAction(
	userId: string,
	action: string,
	label: string,
	emoji: string,
): APISelectMenuOption {
	return {
		value: `festivity/${userId}/${action}`,
		label,
		emoji: { name: emoji },
	};
}

export async function calendarPanel(
	guildId: string,
	userId: string,
	requestedPage = 0,
	notice?: string,
	mode: CalendarMode = "view",
) {
	const where = { guildId };
	const [items, settings] = await Promise.all([
		prisma.festivity.findMany({
			where,
			orderBy: { startDay: "asc" },
			select: { id: true, name: true, startDay: true, endDay: true },
		}),
		prisma.festivitySettings.findUnique({
			where,
			select: { previewUntil: true, defaultKey: true },
		}),
	]);
	const pageCount = Math.max(1, Math.ceil(items.length / 15));
	const page = Math.min(Math.max(0, requestedPage), pageCount - 1);
	const options = items.slice(page * 15, (page + 1) * 15).map((item) => ({
		label: item.name,
		value: item.id,
		description: `${formatAnnualDate(item.startDay)} a ${formatAnnualDate(item.endDay)}`,
	}));
	const previewUntil = settings?.previewUntil;
	const active = previewUntil && previewUntil.getTime() > Date.now();
	const list = options
		.map((item) => `**${item.description}** · ${escapeMarkdown(item.label)}`)
		.join("\n");
	const body = [
		notice,
		list || "Use Nova festividade para começar o calendário.",
		active
			? `**Teste ativo** · termina <t:${Math.floor(previewUntil.getTime() / 1000)}:R>`
			: undefined,
		`-# Horário de São Paulo · Página ${page + 1} de ${pageCount} · ${settings?.defaultKey ? "Ícone padrão salvo" : "Sem ícone padrão"}`,
	]
		.filter(Boolean)
		.join("\n\n");
	const prefix = `festivity/${userId}/`;
	const control =
		mode === "view"
			? "select"
			: mode === "edit-list"
				? "edit-select"
				: "remove-select";
	const placeholder =
		mode === "view"
			? "Ver prévia de uma festividade"
			: mode === "edit-list"
				? "Escolher festividade para editar"
				: "Escolher festividade para remover";
	const sections: NonNullable<Parameters<typeof festivityCard>[2]> = [];

	if (options.length)
		sections.push({
			heading: "Festividades",
			row: panelMenu(prefix + control, placeholder, options),
		});

	const pageAction = mode === "view" ? "page" : mode;
	const navigation = [];
	if (page > 0)
		navigation.push(
			button(`${prefix}${pageAction}/${page - 1}`, "Anterior", undefined, "⬅️"),
		);
	if (page + 1 < pageCount)
		navigation.push(
			button(`${prefix}${pageAction}/${page + 1}`, "Próxima", undefined, "➡️"),
		);

	if (mode === "view") {
		const actions = [
			festivityAction(userId, "create", "Nova festividade", "➕"),
		];

		if (items.length)
			actions.push(
				festivityAction(
					userId,
					`edit-list/${page}`,
					"Editar uma festividade",
					"✏️",
				),
				festivityAction(
					userId,
					`remove-list/${page}`,
					"Remover uma festividade",
					"🗑️",
				),
			);

		actions.push(
			active
				? festivityAction(userId, "restore", "Restaurar calendário", "↩️")
				: festivityAction(userId, "sync", "Sincronizar agora", "🔄"),
		);
		if (settings?.defaultKey)
			actions.push(
				festivityAction(userId, "remove-default", "Remover ícone padrão", "🖼️"),
			);
		sections.push({
			heading: "Calendário",
			row: panelMenu(prefix + "actions", "Ações do calendário", actions),
		});
	} else
		navigation.push(
			button(`${prefix}page/${page}`, "Voltar ao calendário", undefined, "↩️"),
		);

	if (navigation.length) sections.push({ row: buttons(...navigation) });
	return festivityCard("🗓️ Calendário de festividades", body, sections);
}

export function festivityPreview(
	item: {
		id: string;
		name: string;
		serverName: string | null;
		startDay: number;
		endDay: number;
		image: string;
	},
	userId: string,
) {
	const file = item.image.startsWith("data:image/png")
		? "icon.png"
		: "icon.jpg";
	const body = [
		`**Período anual** · ${formatAnnualDate(item.startDay)} a ${formatAnnualDate(item.endDay)}`,
		`**Nome do servidor** · ${escapeMarkdown(item.serverName ?? "Nome padrão")}`,
		"-# Aplicar um teste muda o visual do servidor para todos.",
	].join("\n");
	const actions = [
		festivityAction(userId, `test/${item.id}`, "Aplicar teste por 2 min", "▶️"),
		festivityAction(userId, `duration/${item.id}`, "Escolher duração", "⏱️"),
		festivityAction(userId, `edit/${item.id}`, "Editar", "✏️"),
		festivityAction(userId, `remove/${item.id}`, "Remover", "🗑️"),
	];
	return {
		...festivityCard(
			escapeMarkdown(item.name),
			body,
			[
				{
					heading: "Ações da prévia",
					row: panelMenu(
						`festivity/${userId}/actions`,
						"Escolher ação",
						actions,
					),
				},
				{
					row: buttons(
						button(
							`festivity/${userId}/page/0`,
							"Voltar ao calendário",
							undefined,
							"↩️",
						),
					),
				},
			],
			{ url: "attachment://" + file, description: "Ícone da festividade" },
		),
		files: [
			{
				attachment: Buffer.from(item.image.split(",")[1], "base64"),
				name: file,
			},
		],
	};
}

export function festivityModal(
	userId: string,
	item?: {
		id: string;
		name: string;
		startDay: number;
		endDay: number;
		serverName: string | null;
	},
) {
	const field = (
		id: string,
		label: string,
		length: number,
		value: string,
		required = true,
	) => {
		const input = new TextInputBuilder()
			.setCustomId(id)
			.setLabel(label)
			.setMaxLength(length)
			.setStyle(TextInputStyle.Short)
			.setRequired(required);
		if (value) input.setValue(value);
		return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
	};
	return new ModalBuilder()
		.setCustomId(
			`festivity/${userId}/${item ? `save-edit/${item.id}` : "save-create"}`,
		)
		.setTitle(item ? "Editar festividade" : "Nova festividade")
		.addComponents(
			field("name", "Nome da festividade", 80, item?.name ?? ""),
			field(
				"start",
				"Primeiro dia (DD/MM)",
				5,
				item ? formatAnnualDate(item.startDay) : "",
			),
			field(
				"end",
				"Último dia (DD/MM)",
				5,
				item ? formatAnnualDate(item.endDay) : "",
			),
			field(
				"server_name",
				"Nome do servidor durante o evento",
				100,
				item?.serverName ?? "",
				false,
			),
			field(
				"image_url",
				item
					? "Novo link de ícone (vazio mantém o atual)"
					: "Link do ícone no CDN do Discord",
				1000,
				"",
				!item,
			),
		);
}
