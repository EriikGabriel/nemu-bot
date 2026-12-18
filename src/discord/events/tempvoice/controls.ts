import { authorize } from "@features/tempvoice/roomAccess.js";
import { serialize } from "@features/tempvoice/roomLock.js";
import { createRoomPanel } from "@features/tempvoice/roomSummary.js";
import { applyRoomProfile, saveRoomProfile } from "@features/tempvoice/tempvoiceProfile.js";
import { type ButtonInteraction, type Interaction, MessageFlags, type StringSelectMenuInteraction } from "discord.js";
import { createEvent } from "#base";
import { openControl, openPublicControl } from "./roomForms.js";
import { applyControl, reopenPanel } from "./roomSettings.js";

const ephemeral = MessageFlags.Ephemeral;

async function runProfileControl(
	interaction: ButtonInteraction | StringSelectMenuInteraction,
	channelId: string,
	action: "save-profile" | "apply-profile",
	expectedOwner?: string,
) {
	await interaction.deferReply({ flags: ephemeral });
	const member = await interaction.guild!.members.fetch(interaction.user.id);
	const payload = await serialize(`room:${channelId}`, async () => {
		const room = await authorize(member, channelId, expectedOwner);
		if (!expectedOwner && interaction.message.id !== room.record.panelMessageId)
			throw new Error(reopenPanel);
		if (member.id !== room.record.ownerId)
			throw new Error(
				"Somente o dono atual pode salvar ou aplicar seu perfil.",
			);

		if (action === "save-profile") {
			const channel = await saveRoomProfile(room);
			return createRoomPanel(
				channel,
				room.record,
				member.id,
				"Perfil salvo para este servidor.",
			);
		}

		const { channel, record } = await applyRoomProfile(room);
		return createRoomPanel(
			channel,
			record,
			member.id,
			"Perfil aplicado à sala.",
		);
	});
	await interaction.editReply(payload);
}

export async function handleTempVoiceInteraction(interaction: Interaction) {
	if (
		(!interaction.isButton() &&
			!interaction.isStringSelectMenu() &&
			!interaction.isUserSelectMenu() &&
			!interaction.isModalSubmit()) ||
		(!interaction.customId.startsWith("tv/") &&
			!interaction.customId.startsWith("tv-public/"))
	)
		return;

	const guild = interaction.guild;
	if (!guild) return;
	const [route, channelId, action, expectedOwner] =
		interaction.customId.split("/");

	try {
		if (route === "tv-public") {
			if (
				(!interaction.isButton() && !interaction.isStringSelectMenu()) ||
				interaction.channelId !== channelId ||
				!interaction.message.flags.has(MessageFlags.IsComponentsV2)
			) {
				await interaction.reply({ content: reopenPanel, flags: ephemeral });
				return;
			}

			if (interaction.isButton() && action === "apply-profile") {
				await runProfileControl(interaction, channelId, action);
				return;
			}

			if (
				interaction.isStringSelectMenu() &&
				action === "settings" &&
				interaction.values[0] === "save-profile"
			) {
				await runProfileControl(interaction, channelId, "save-profile");
				return;
			}

			const member = await guild.members.fetch(interaction.user.id);
			await openPublicControl(
				interaction,
				await authorize(member, channelId),
				action,
			);
			return;
		}

		const publicSource =
			interaction.message && !interaction.message.flags.has(ephemeral);

		if (
			!expectedOwner ||
			(publicSource &&
				(!interaction.isModalSubmit() ||
					interaction.channelId !== channelId ||
					!interaction.message?.flags.has(MessageFlags.IsComponentsV2)))
		) {
			await interaction.reply({ content: reopenPanel, flags: ephemeral });
			return;
		}

		if (interaction.isButton()) {
			if (action === "save-profile" || action === "apply-profile") {
				await runProfileControl(interaction, channelId, action, expectedOwner);
				return;
			}

			const member = await guild.members.fetch(interaction.user.id);
			await openControl(
				interaction,
				await authorize(member, channelId, expectedOwner),
				action,
			);
			return;
		}

		await interaction.deferReply({ flags: ephemeral });
		const member = await guild.members.fetch(interaction.user.id);
		const payload = await serialize(`room:${channelId}`, async () => {
			const room = await authorize(member, channelId, expectedOwner);
			if (
				publicSource &&
				interaction.message?.id !== room.record.panelMessageId
			)
				throw new Error(reopenPanel);
			return applyControl(interaction, room, action);
		});
		await interaction.editReply(payload);
	} catch (error) {
		console.error("[TempVoice] Controle falhou", error);
		const content =
			error instanceof Error && !("code" in error)
				? error.message
				: "Não foi possível concluir. Confira as permissões do bot e tente novamente.";
		if (interaction.deferred || interaction.replied)
			await interaction.editReply({ content }).catch(console.error);
		else
			await interaction
				.reply({ content, flags: ephemeral })
				.catch(console.error);
	}
}

export default createEvent({
	name: "tempvoiceControls",
	event: "interactionCreate",
	run: handleTempVoiceInteraction,
});
