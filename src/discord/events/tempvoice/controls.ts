import { roomMenuOptions } from "@features/tempvoice/roomChannelPanel.js";
import { createRoomPanel } from "@features/tempvoice/roomSummary.js";
import {
	applyAccess,
	authorize,
	isValidVoiceBitrate,
	minVoiceBitrate,
	type Privacy,
	privacyLabels,
	privacyModes,
	serialize,
	transferOwner,
} from "@features/tempvoice/tempvoice.js";
import {
	applyRoomProfile,
	saveRoomProfile,
} from "@features/tempvoice/tempvoiceProfile.js";
import {
	ActionRowBuilder,
	type ButtonInteraction,
	channelLink,
	type Interaction,
	MessageFlags,
	ModalBuilder,
	type ModalSubmitInteraction,
	PermissionFlagsBits,
	RESTJSONErrorCodes,
	Routes,
	StringSelectMenuBuilder,
	type StringSelectMenuInteraction,
	TextInputBuilder,
	TextInputStyle,
	UserSelectMenuBuilder,
	type UserSelectMenuInteraction,
} from "discord.js";
import { createEvent } from "#base";
import { prisma } from "#database";

const ephemeral = MessageFlags.Ephemeral;
const reopenPanel =
	"Use os menus no chat da sala ou /room panel para ver o resumo.";
const updated = "Configuração atualizada.";
const maxStatusLength = 500;
const memberActions = [
	"invite",
	"revoke",
	"block",
	"unblock",
	"kick",
	"transfer",
] as const;

type MemberAction = (typeof memberActions)[number];

type AuthorizedRoom = Awaited<ReturnType<typeof authorize>>;

type RoomSubmission =
	| ModalSubmitInteraction
	| StringSelectMenuInteraction
	| UserSelectMenuInteraction;

function isMemberAction(action: string): action is MemberAction {
	return memberActions.some((value) => value === action);
}

async function openControl(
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

async function changeMemberAccess(
	interaction: UserSelectMenuInteraction,
	room: AuthorizedRoom,
	action: MemberAction,
) {
	const { record, channel } = room;
	const channelId = channel.id;
	const userId = interaction.values[0];
	const target = await channel.guild.members.fetch(userId);

	if (action === "transfer") {
		if (target.user.bot || target.voice.channelId !== channelId)
			throw new Error("Escolha uma pessoa presente na sala.");
		await transferOwner(channel, userId);
		return "Dono transferido. O novo dono pode usar os menus no chat da sala.";
	}

	if (
		target.id === record.ownerId ||
		target.id === interaction.client.user.id ||
		target.permissions.has(PermissionFlagsBits.ManageChannels)
	) {
		throw new Error(
			"O dono, o bot e moderadores não podem ter o acesso alterado por estes controles.",
		);
	}

	const entry = record.access.find((item) => item.userId === userId);

	if (action === "invite" || action === "block") {
		if (action === "invite" && entry?.kind === "BLOCK")
			throw new Error("Desbloqueie esse membro antes de convidar.");
		const kind = action === "invite" ? "ALLOW" : "BLOCK";
		await prisma.tempVoiceAccess.upsert({
			where: { channelId_userId: { channelId, userId } },
			create: { channelId, userId, kind },
			update: { kind },
		});
		await applyAccess(channel);
		if (action === "invite")
			return `Acesso liberado. Compartilhe o link ${channelLink(channelId, channel.guild.id)}`;
		if (target.voice.channelId === channelId)
			await target.voice.disconnect("Bloqueado pelo dono da sala");
	} else if (action === "revoke" || action === "unblock") {
		const kind = action === "revoke" ? "ALLOW" : "BLOCK";
		await prisma.tempVoiceAccess.deleteMany({
			where: { channelId, userId, kind },
		});
		await applyAccess(channel);

		if (
			action === "revoke" &&
			entry?.kind === "ALLOW" &&
			record.privacy !== "OPEN" &&
			target.voice.channelId === channelId
		) {
			await target.voice.disconnect("Convite revogado");
		}
	} else {
		if (target.voice.channelId !== channelId)
			throw new Error("Esse membro não está na sala.");
		await target.voice.disconnect("Removido pelo dono da sala");
	}

	return updated;
}

async function applyControl(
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

async function openPublicControl(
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
