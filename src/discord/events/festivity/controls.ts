import {
	saveFestivity,
	saveFestivitySettings,
	syncFestivity,
	withFestivityLock,
} from "@features/festivity/festivity.js";
import {
	calendarPanel,
	festivityCard,
	festivityModal,
	festivityPreview,
} from "@features/festivity/festivityUI.js";
import { button, buttons } from "@shared/buttons.js";
import { canManage } from "@shared/commandAccess.js";
import {
	ActionRowBuilder,
	ButtonStyle,
	escapeMarkdown,
	type Interaction,
	type InteractionEditReplyOptions,
	MessageFlags,
	ModalBuilder,
	TextInputBuilder,
	TextInputStyle,
} from "discord.js";
import { createEvent } from "#base";
import { prisma } from "#database";

const menuActions = [
	"page",
	"sync",
	"restore",
	"test",
	"duration",
	"remove",
	"preview",
	"edit",
	"edit-list",
	"remove-list",
	"create",
	"remove-default",
];

export async function handleFestivityInteraction(interaction: Interaction) {
	if (
		(!interaction.isButton() &&
			!interaction.isStringSelectMenu() &&
			!interaction.isModalSubmit()) ||
		!interaction.customId.startsWith("festivity/")
	)
		return;

	const [, owner, control, buttonArgument] = interaction.customId.split("/");
	const guild = interaction.guild;

	if (
		!guild ||
		owner !== interaction.user.id ||
		!canManage(interaction, "festivity")
	) {
		await interaction.reply({
			content:
				"Este painel é privado e exige acesso às festividades. Use /festivity panel para abrir o seu.",
			flags: ["Ephemeral"],
		});
		return;
	}

	const viaMenu = interaction.isStringSelectMenu() && control === "actions";
	let action = control;
	let argument = buttonArgument;

	if (viaMenu) {
		const value = interaction.values[0] ?? "";
		const [namespace, selectedOwner, selectedAction, selectedArgument] =
			value.split("/");

		if (
			namespace !== "festivity" ||
			selectedOwner !== owner ||
			!menuActions.includes(selectedAction)
		) {
			await interaction.reply({
				content: "Abra um novo painel com /festivity panel.",
				flags: ["Ephemeral"],
			});
			return;
		}

		action = selectedAction;
		argument = selectedArgument;
	}

	if (viaMenu && action === "create") {
		await interaction.showModal(festivityModal(owner));
		return;
	}

	if (
		interaction.isStringSelectMenu() &&
		(action === "edit" || action === "edit-select")
	) {
		const id = action === "edit-select" ? interaction.values[0] : argument;

		try {
			if (!id) throw new Error("Selecione uma festividade no painel.");
			const item = await prisma.festivity.findFirst({
				where: { id, guildId: guild.id },
				select: {
					id: true,
					name: true,
					startDay: true,
					endDay: true,
					serverName: true,
				},
			});
			if (!item)
				throw new Error(
					"Essa festividade já foi removida. Abra /festivity panel.",
				);
			await interaction.showModal(festivityModal(owner, item));
		} catch (error) {
			console.error("[Festivity] Falha ao abrir edição:", error);
			await interaction.reply({
				content:
					error instanceof Error && !("code" in error)
						? error.message
						: "Não foi possível abrir a edição.",
				flags: ["Ephemeral"],
			});
		}

		return;
	}

	if (action === "duration" && (interaction.isButton() || viaMenu)) {
		await interaction.showModal(
			new ModalBuilder()
				.setTitle("Testar no servidor")
				.setCustomId(`festivity/${owner}/apply/${argument}`)
				.addComponents(
					new ActionRowBuilder<TextInputBuilder>().addComponents(
						new TextInputBuilder()
							.setCustomId("minutes")
							.setStyle(TextInputStyle.Short)
							.setLabel("Duração em minutos (1 a 30)")
							.setValue("2")
							.setRequired(true),
					),
				),
		);
		return;
	}

	if (
		!interaction.isModalSubmit() &&
		interaction.message.flags.has(MessageFlags.Ephemeral) &&
		interaction.message.flags.has(MessageFlags.IsComponentsV2)
	)
		await interaction.deferUpdate();
	else await interaction.deferReply({ flags: ["Ephemeral"] });

	const show = (payload: InteractionEditReplyOptions) =>
		interaction.editReply({ attachments: [], ...payload });

	try {
		await withFestivityLock(guild.id, async () => {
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
		});
	} catch (error) {
		console.error("[Festivity] Falha no painel:", error);
		await show(
			festivityCard(
				"Festividades",
				error instanceof Error && !("code" in error)
					? error.message
					: "Não foi possível concluir. Confira as permissões do bot e abra /festivity panel.",
			),
		);
	}
}

export default createEvent({
	name: "festivityControls",
	event: "interactionCreate",
	run: handleFestivityInteraction,
});
