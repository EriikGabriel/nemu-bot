import type { Prisma } from "@database/prisma/client.js";
import { birthdayDate } from "@features/birthday/birthdayAnnounce.js";
import {
	defaultBirthdayMessage,
	defaultBotBirthdayMessage,
	renderBirthdayMessage,
	validateBirthdayMessage,
} from "@features/birthday/birthdayMessages.js";
import {
	birthdayCard,
	birthdayChannelPicker,
	birthdayMessageModal,
	birthdayMessagePreview,
	birthdayPanel,
	birthdayRolePicker,
} from "@features/birthday/birthdayPanel.js";
import {
	syncBirthdayRoles,
	validateBirthdayRole,
} from "@features/birthday/birthdayRoles.js";
import { canManage } from "@shared/commandAccess.js";
import {
	type Interaction,
	MessageFlags,
	PermissionFlagsBits,
} from "discord.js";
import { createEvent } from "#base";
import { prisma } from "#database";

function saveBirthdayConfig(
	guildId: string,
	config: Pick<
		Prisma.GuildConfigCreateInput,
		| "birthdayChannelId"
		| "birthdayMessage"
		| "birthdayBotMessage"
		| "birthdayRoleId"
	>,
) {
	return prisma.guildConfig.upsert({
		where: { guildId },
		create: { guildId, ...config },
		update: config,
		select: { guildId: true },
	});
}

async function birthdayAnnouncementTemplate(guildId: string, bot: boolean) {
	const config = await prisma.guildConfig.findUnique({
		where: { guildId },
		select: { birthdayMessage: true, birthdayBotMessage: true },
	});
	return (bot ? config?.birthdayBotMessage : config?.birthdayMessage) ?? null;
}

export async function handleBirthdayInteraction(interaction: Interaction) {
	if (
		(!interaction.isButton() &&
			!interaction.isStringSelectMenu() &&
			!interaction.isRoleSelectMenu() &&
			!interaction.isChannelSelectMenu() &&
			!interaction.isModalSubmit()) ||
		!interaction.customId.startsWith("birthday-panel/")
	)
		return;

	const [, userId, control] = interaction.customId.split("/");
	const guild = interaction.guild;

	if (
		!guild ||
		userId !== interaction.user.id ||
		!canManage(interaction, "config")
	) {
		await interaction.reply({
			content:
				"Abra seu próprio /birthday panel com acesso de administração ou moderação.",
			flags: ["Ephemeral"],
		});
		return;
	}

	const action =
		interaction.isStringSelectMenu() && control === "actions"
			? interaction.values[0]
			: undefined;
	const administrator = !!interaction.memberPermissions?.has(
		PermissionFlagsBits.Administrator,
	);
	const botAnnouncement =
		action === "bot-message" ||
		action === "bot-preview" ||
		action === "bot-reset" ||
		(interaction.isModalSubmit() && control === "save-bot-message");

	if (botAnnouncement && !administrator) {
		await interaction.reply({
			content:
				"Somente administradores do servidor podem configurar a mensagem de aniversário da Nemu.",
			flags: ["Ephemeral"],
		});
		return;
	}

	try {
		if (
			(action === "message" || action === "bot-message") &&
			interaction.isStringSelectMenu()
		) {
			const template = await birthdayAnnouncementTemplate(
				guild.id,
				botAnnouncement,
			);
			await interaction.showModal(
				birthdayMessageModal(userId, template, botAnnouncement),
			);
			return;
		}

		if (
			interaction.isModalSubmit() ||
			!interaction.message.flags.has(MessageFlags.IsComponentsV2) ||
			!interaction.message.flags.has(MessageFlags.Ephemeral)
		)
			await interaction.deferReply({ flags: ["Ephemeral"] });
		else await interaction.deferUpdate();

		let notice: string | undefined;

		if (
			interaction.isModalSubmit() &&
			(control === "save-message" || control === "save-bot-message")
		) {
			const message = validateBirthdayMessage(
				interaction.fields.getTextInputValue("message"),
			);
			await saveBirthdayConfig(
				guild.id,
				botAnnouncement
					? { birthdayBotMessage: message }
					: { birthdayMessage: message },
			);
			notice = botAnnouncement
				? "Mensagem de aniversário da Nemu salva."
				: "Mensagem de aniversário salva.";
		} else if (interaction.isChannelSelectMenu() && control === "channel") {
			const channel = interaction.channels.get(interaction.values[0]);
			if (!channel)
				throw new Error("Selecione um canal de texto deste servidor.");
			await saveBirthdayConfig(guild.id, { birthdayChannelId: channel.id });
			notice = "Canal de anúncios atualizado.";
		} else if (interaction.isRoleSelectMenu() && control === "role") {
			const role = await guild.roles.fetch(interaction.values[0]);
			if (!role) throw new Error("Selecione um cargo deste servidor.");
			const actor = await guild.members.fetch(interaction.user.id);
			validateBirthdayRole(role, actor);
			await saveBirthdayConfig(guild.id, { birthdayRoleId: role.id });
			const { day, month } = birthdayDate();
			await syncBirthdayRoles(guild, day, month);
			notice = "Cargo de aniversário configurado.";
		} else if (action === "reset" || action === "bot-reset") {
			await saveBirthdayConfig(
				guild.id,
				botAnnouncement
					? { birthdayBotMessage: null }
					: { birthdayMessage: null },
			);
			notice = botAnnouncement
				? "Mensagem padrão da Nemu restaurada."
				: "Mensagem padrão restaurada.";
		} else if (action === "disable-role") {
			if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles))
				throw new Error(
					"Você precisa de Gerenciar cargos para desativar o cargo de aniversário.",
				);
			await saveBirthdayConfig(guild.id, { birthdayRoleId: null });
			const { day, month } = birthdayDate();
			await syncBirthdayRoles(guild, day, month);
			notice = "Cargo de aniversário desativado.";
		} else if (action === "channel") {
			await interaction.editReply(birthdayChannelPicker(userId));
			return;
		} else if (action === "role") {
			await interaction.editReply(birthdayRolePicker(userId));
			return;
		} else if (action === "preview" || action === "bot-preview") {
			const memberId = botAnnouncement ? interaction.client.user.id : userId;
			const [template, member, date] = await Promise.all([
				birthdayAnnouncementTemplate(guild.id, botAnnouncement),
				guild.members.fetch(memberId),
				botAnnouncement
					? prisma.birthday.findUnique({
							where: { userId: memberId },
							select: { day: true, month: true },
						})
					: undefined,
			]);
			const { day, month } = date ?? birthdayDate();
			const fallback = botAnnouncement
				? defaultBotBirthdayMessage
				: defaultBirthdayMessage;
			const message = renderBirthdayMessage(
				template ?? fallback,
				member,
				guild.name,
				day,
				month,
			);
			await interaction.editReply(
				birthdayMessagePreview(userId, message, botAnnouncement),
			);
			return;
		} else if (
			action !== "back" &&
			!(interaction.isButton() && control === "back")
		) {
			throw new Error("Abra /birthday panel para acessar as configurações.");
		}

		await interaction.editReply(
			await birthdayPanel(guild.id, userId, { administrator, notice }),
		);
	} catch (error) {
		console.error("[Birthday] Falha no painel", error);
		const message =
			error instanceof Error && !("code" in error)
				? error.message
				: "Não foi possível concluir. Confira as permissões do Nemu e tente novamente.";
		if (interaction.deferred || interaction.replied)
			await interaction.editReply(birthdayCard("Aniversários", message));
		else await interaction.reply({ content: message, flags: ["Ephemeral"] });
	}
}

export default createEvent({
	name: "birthdayPanelControls",
	event: "interactionCreate",
	run: handleBirthdayInteraction,
});
