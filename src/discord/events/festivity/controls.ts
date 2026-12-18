import { withFestivityLock } from "@features/festivity/festivity.js";
import { festivityCard } from "@features/festivity/festivityUI.js";
import { canManage } from "@shared/commandAccess.js";
import { type Interaction, type InteractionEditReplyOptions, MessageFlags } from "discord.js";
import { createEvent } from "#base";
import { updateFestivityPanel } from "./calendarActions.js";
import { openFestivityForm } from "./forms.js";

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

	const input = { interaction, guild, owner, control, action, argument, viaMenu };
	if (await openFestivityForm(input)) return;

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
		await withFestivityLock(guild.id, () => updateFestivityPanel(input, show));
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
