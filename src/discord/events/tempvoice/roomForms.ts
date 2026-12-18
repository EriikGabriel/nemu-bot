import type { AuthorizedRoom } from "@features/tempvoice/roomAccess.js";
import { roomMenuOptions } from "@features/tempvoice/roomChannelPanel.js";
import { createRoomPanel } from "@features/tempvoice/roomSummary.js";
import { privacyLabels, privacyModes } from "@features/tempvoice/roomRules.js";
import {
	ActionRowBuilder, type ButtonInteraction, MessageFlags, ModalBuilder, StringSelectMenuBuilder,
	type StringSelectMenuInteraction, TextInputBuilder, TextInputStyle, UserSelectMenuBuilder,
} from "discord.js";
import { isMemberAction } from "./memberAccess.js";
import { maxStatusLength, reopenPanel } from "./roomSettings.js";

const ephemeral = MessageFlags.Ephemeral;

export async function openControl(
	interaction: ButtonInteraction | StringSelectMenuInteraction,
	room: AuthorizedRoom,
	action: string,
) {
	const { channel, record } = room;
	const customId = `tv/${channel.id}/${action}/${record.ownerId}`;

	if (action === "config") {
		const name = new TextInputBuilder()
			.setCustomId("name")
			.setLabel("Nome")
			.setStyle(TextInputStyle.Short)
			.setRequired(true)
			.setMaxLength(100)
			.setValue(channel.name);
		const limit = new TextInputBuilder()
			.setCustomId("limit")
			.setLabel("Limite de 0 a 99 (0 = sem limite)")
			.setStyle(TextInputStyle.Short)
			.setRequired(true)
			.setValue(String(channel.userLimit));
		await interaction.showModal(
			new ModalBuilder()
				.setCustomId(customId)
				.setTitle("Configurar sala")
				.addComponents(
					new ActionRowBuilder<TextInputBuilder>().addComponents(name),
					new ActionRowBuilder<TextInputBuilder>().addComponents(limit),
				),
		);
		return;
	}

	if (action === "bitrate") {
		const input = new TextInputBuilder()
			.setCustomId("bitrate")
			.setLabel("Bitrate em bits/s")
			.setStyle(TextInputStyle.Short)
			.setRequired(true)
			.setPlaceholder("Ex.: 64000 para 64 kb/s");
		if (interaction.user.id === record.ownerId)
			input.setValue(String(channel.bitrate));
		await interaction.showModal(
			new ModalBuilder()
				.setCustomId(customId)
				.setTitle("Ajustar bitrate")
				.addComponents(
					new ActionRowBuilder<TextInputBuilder>().addComponents(input),
				),
		);
		return;
	}

	if (action === "status") {
		const input = new TextInputBuilder()
			.setCustomId("status")
			.setLabel("Status do canal")
			.setStyle(TextInputStyle.Short)
			.setRequired(false)
			.setMaxLength(maxStatusLength)
			.setPlaceholder(
				"Ex.: Procurando mais 2 pessoas. Deixe vazio para limpar.",
			);
		await interaction.showModal(
			new ModalBuilder()
				.setCustomId(customId)
				.setTitle("Alterar status")
				.addComponents(
					new ActionRowBuilder<TextInputBuilder>().addComponents(input),
				),
		);
		return;
	}

	if (action === "privacy") {
		const menu = new StringSelectMenuBuilder()
			.setCustomId(customId)
			.setPlaceholder("Privacidade")
			.addOptions(
				privacyModes.map((value) => ({
					label: privacyLabels[value],
					value,
					default:
						interaction.user.id === record.ownerId && record.privacy === value,
				})),
			);
		await interaction.reply({
			flags: ephemeral,
			components: [
				new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu),
			],
		});
		return;
	}

	if (!isMemberAction(action)) throw new Error("Controle inválido.");
	const menu = new UserSelectMenuBuilder()
		.setCustomId(customId)
		.setPlaceholder("Membro")
		.setMaxValues(1);
	await interaction.reply({
		flags: ephemeral,
		content:
			action === "invite"
				? "Selecione um membro para liberar o acesso e receber o link para compartilhar."
				: "Selecione um membro.",
		components: [
			new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(menu),
		],
	});
}

export async function openPublicControl(
	interaction: ButtonInteraction | StringSelectMenuInteraction,
	room: AuthorizedRoom,
	control: string,
) {
	const { channel, record } = room;
	if (interaction.message.id !== record.panelMessageId)
		throw new Error(reopenPanel);

	if (interaction.isButton() && control === "panel") {
		await interaction.reply({
			...createRoomPanel(channel, record, interaction.user.id),
			flags: ephemeral,
		});
		return;
	}

	if (
		interaction.isStringSelectMenu() &&
		(control === "settings" || control === "access")
	) {
		const action = interaction.values[0];

		if (roomMenuOptions[control].some((option) => option.value === action)) {
			await openControl(interaction, room, action);
			return;
		}
	}

	throw new Error(`Controle inválido. ${reopenPanel}`);
}
