import { applyAccess, type AuthorizedRoom } from "@features/tempvoice/roomAccess.js";
import { transferOwner } from "@features/tempvoice/roomLifecycle.js";
import { channelLink, PermissionFlagsBits, type UserSelectMenuInteraction } from "discord.js";
import { prisma } from "#database";

const memberActions = [
	"invite",
	"revoke",
	"block",
	"unblock",
	"kick",
	"transfer",
] as const;

type MemberAction = (typeof memberActions)[number];

export function isMemberAction(action: string): action is MemberAction {
	return memberActions.some((value) => value === action);
}

export async function changeMemberAccess(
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

	return "Configuração atualizada.";
}
