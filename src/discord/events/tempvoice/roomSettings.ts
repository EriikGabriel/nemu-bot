import { applyAccess, type AuthorizedRoom } from "@features/tempvoice/roomAccess.js";
import { isValidVoiceBitrate, minVoiceBitrate, type Privacy, privacyModes } from "@features/tempvoice/roomRules.js";
import { createRoomPanel } from "@features/tempvoice/roomSummary.js";
import {
	type ModalSubmitInteraction, RESTJSONErrorCodes, Routes, type StringSelectMenuInteraction,
	type UserSelectMenuInteraction,
} from "discord.js";
import { prisma } from "#database";
import { changeMemberAccess, isMemberAction } from "./memberAccess.js";

export const reopenPanel =
	"Use os menus no chat da sala ou /room panel para ver o resumo.";
const updated = "Configuração atualizada.";
export const maxStatusLength = 500;

type RoomSubmission =
	| ModalSubmitInteraction
	| StringSelectMenuInteraction
	| UserSelectMenuInteraction;

export async function applyControl(
	interaction: RoomSubmission,
	room: AuthorizedRoom,
	action: string,
) {
	let { channel } = room;
	let notice = updated;

	if (interaction.isModalSubmit() && action === "config") {
		const name = interaction.fields.getTextInputValue("name").trim();
		const raw = interaction.fields.getTextInputValue("limit").trim();
		const limit = Number(raw);

		if (
			!name ||
			name.length > 100 ||
			!/^\d+$/.test(raw) ||
			!Number.isInteger(limit) ||
			limit < 0 ||
			limit > 99
		) {
			throw new Error(
				"Informe nome de 1–100 caracteres e limite inteiro de 0–99.",
			);
		}

		channel = await channel.edit({ name, userLimit: limit });
	} else if (interaction.isModalSubmit() && action === "bitrate") {
		const raw = interaction.fields.getTextInputValue("bitrate").trim();
		const bitrate = Number(raw);
		const maximum = channel.guild.maximumBitrate;
		if (!/^\d+$/.test(raw) || !isValidVoiceBitrate(bitrate, maximum)) {
			throw new Error(
				`Informe um bitrate inteiro de ${minVoiceBitrate} a ${maximum} bits/s.`,
			);
		}
		channel = await channel.edit({ bitrate });
	} else if (interaction.isModalSubmit() && action === "status") {
		const status = interaction.fields.getTextInputValue("status").trim();
		if (status.length > maxStatusLength)
			throw new Error(`O status deve ter até ${maxStatusLength} caracteres.`);

		try {
			await channel.client.rest.put(Routes.channelVoiceStatus(channel.id), {
				body: { status: status || null },
			});
		} catch (error) {
			if (
				(error as { code?: number }).code ===
				RESTJSONErrorCodes.MissingPermissions
			)
				throw new Error(
					"O Nemu precisa das permissões Definir status do canal de voz e Gerenciar canais.",
				);
			throw error;
		}

		notice = status
			? "Status do canal atualizado."
			: "Status do canal removido.";
	} else if (interaction.isStringSelectMenu() && action === "privacy") {
		const privacy = interaction.values[0] as Privacy;
		if (!privacyModes.includes(privacy))
			throw new Error("Privacidade inválida.");
		await prisma.tempVoiceChannel.update({
			where: { channelId: channel.id },
			data: { privacy },
		});
		await applyAccess(channel);
	} else if (interaction.isUserSelectMenu() && isMemberAction(action)) {
		notice = await changeMemberAccess(interaction, room, action);
		if (action === "transfer")
			return { content: notice, allowedMentions: { parse: [] } };
	} else {
		throw new Error(`Controle inválido. ${reopenPanel}`);
	}

	const record = await prisma.tempVoiceChannel.findUniqueOrThrow({
		where: { channelId: channel.id },
		include: { access: true },
	});
	return createRoomPanel(channel, record, interaction.user.id, notice);
}
