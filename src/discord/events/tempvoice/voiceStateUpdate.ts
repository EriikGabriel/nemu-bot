import { accessOverwrites } from "@features/tempvoice/roomAccess.js";
import { cancelDeletion, noteJoin, noteLeave, settleChannel } from "@features/tempvoice/roomLifecycle.js";
import { serialize } from "@features/tempvoice/roomLock.js";
import { publishRoomPanel } from "@features/tempvoice/roomPanelPublication.js";
import {
	type Activity,
	ActivityType,
	ChannelType,
	RESTJSONErrorCodes,
	VoiceChannel,
	type VoiceState,
} from "discord.js";
import { createEvent } from "#base";
import { prisma } from "#database";

const gameEmojis = new Map([
	["among us", "🚀"],
	["apex legends", "🎯"],
	["counter-strike 2", "🎯"],
	["cs2", "🎯"],
	["dead by daylight", "🪝"],
	["dota 2", "⚔️"],
	["fortnite", "🚌"],
	["genshin impact", "✨"],
	["grand theft auto v", "🚘"],
	["gta v", "🚘"],
	["league of legends", "⚔️"],
	["minecraft", "⛏️"],
	["overwatch 2", "🛡️"],
	["rocket league", "⚽"],
	["stardew valley", "🌱"],
	["terraria", "🌳"],
	["valorant", "🎯"],
]);

function gameArtworkUrl(activity: Activity | undefined) {
	if (!activity?.assets) return null;

	for (const image of [
		activity.assets.largeImage,
		activity.assets.smallImage,
	]) {
		if (!image) continue;
		if (
			/^\d{17,20}$/.test(image) &&
			/^\d{17,20}$/.test(activity.applicationId ?? "")
		) {
			return `https://cdn.discordapp.com/app-assets/${activity.applicationId}/${image}.png?size=128`;
		}

		if (image.startsWith("mp:external/")) {
			const url = URL.parse(`https://media.discordapp.net/${image.slice(3)}`);
			if (url?.pathname.startsWith("/external/")) return url.href;
		}
	}

	return null;
}

export async function handleVoiceStateUpdate(
	oldState: VoiceState,
	newState: VoiceState,
) {
	const member = newState.member;
	if (!member || oldState.channelId === newState.channelId) return;

	try {
		if (oldState.channel instanceof VoiceChannel) {
			const channel = oldState.channel;
			noteLeave(channel.id, member.id);
			await serialize(`room:${channel.id}`, async () => {
				await prisma.tempVoiceChannel.updateMany({
					where: { channelId: channel.id },
					data: { lastActiveAt: new Date() },
				});
				await settleChannel(channel);
			});
		}

		if (!(newState.channel instanceof VoiceChannel)) return;
		const joinedChannel = newState.channel;
		noteJoin(joinedChannel.id, member.id);
		cancelDeletion(joinedChannel.id);
		await serialize(`room:${joinedChannel.id}`, () =>
			settleChannel(joinedChannel),
		);
		if (member.user.bot) return;
		const entry = await prisma.tempVoiceJoinChannel.findUnique({
			where: { channelId: joinedChannel.id },
			include: { system: true },
		});
		if (!entry?.system.enabled) return;
		const room = await serialize(
			`create:${entry.systemId}:${member.id}`,
			async () => {
				if (member.voice.channelId !== joinedChannel.id) return;
				const existing = await prisma.tempVoiceChannel.findFirst({
					where: { systemId: entry.systemId, ownerId: member.id, pairTopic: null },
				});

				if (existing) {
					const voice = await member.guild.channels
						.fetch(existing.channelId)
						.catch((error) => {
							if (error.code === RESTJSONErrorCodes.UnknownChannel) return null;
							throw error;
						});

					if (voice instanceof VoiceChannel) {
						await member.voice.setChannel(voice);
						return voice;
					}

					await prisma.tempVoiceChannel.deleteMany({
						where: { channelId: existing.channelId },
					});
				}

				const template = await prisma.tempVoiceTemplate.findUnique({
					where: {
						systemId_type: {
							systemId: entry.systemId,
							type: entry.templateType,
						},
					},
				});
				if (!template) throw new Error("Template de entrada não configurado");
				const sequence = template.nameTemplate.includes("{number}")
					? await prisma.tempVoiceSystem.update({
							where: { id: entry.systemId },
							data: { roomSequence: { increment: 1 } },
							select: { roomSequence: true },
						})
					: undefined;
				const activity = member.presence?.activities.find(
					(activity) => activity.type === ActivityType.Playing,
				);
				const game = activity?.name || "Jogando";
				const variables = {
					user: member.displayName,
					game,
					number: String(sequence?.roomSequence ?? ""),
				};
				const emoji =
					template.type === "GAMES"
						? gameEmojis.get(game.trim().toLowerCase())
						: undefined;
				const nameTemplate = emoji
					? template.nameTemplate.replaceAll(/🎮\uFE0F?/gu, emoji)
					: template.nameTemplate;
				const name = nameTemplate
					.replace(
						/\{(user|game|number)\}/g,
						(_, key: keyof typeof variables) => variables[key],
					)
					.slice(0, 100);
				const inheritedLimit = template.inheritVoiceSettings
					? joinedChannel.userLimit
					: 0;
				const inheritedBitrate = template.inheritVoiceSettings
					? joinedChannel.bitrate
					: 64000;
				const channel = await member.guild.channels.create({
					name,
					type: ChannelType.GuildVoice,
					parent: entry.system.categoryId,
					userLimit: template.userLimit ?? inheritedLimit,
					bitrate: Math.min(
						template.bitrate ?? inheritedBitrate,
						member.guild.maximumBitrate,
					),
					permissionOverwrites: accessOverwrites(
						member.guild,
						member.id,
						template.privacy,
						[],
					),
				});

				try {
					await prisma.tempVoiceChannel.create({
						data: {
							channelId: channel.id,
							ownerId: member.id,
							systemId: entry.systemId,
							templateType: template.type,
							privacy: template.privacy,
							gameArtworkUrl:
								template.type === "GAMES" ? gameArtworkUrl(activity) : null,
						},
					});
					if (member.voice.channelId !== joinedChannel.id)
						throw new Error("O usuário saiu da entrada durante a criação");
					await member.voice.setChannel(channel);
				} catch (error) {
					// Delete Discord first: keep the database record available for recovery if deletion fails.
					await channel.delete("Criação incompleta");
					await prisma.tempVoiceChannel.deleteMany({
						where: { channelId: channel.id },
					});
					throw error;
				}

				return channel;
			},
		);

		if (room) {
			await publishRoomPanel(room).catch((error) =>
				console.error("[TempVoice] Falha ao publicar painel", room.id, error),
			);
		}
	} catch (error) {
		console.error("[TempVoice] Falha ao processar mudança de voz", error);
	}
}

export default createEvent({
	name: "voiceStateUpdate",
	event: "voiceStateUpdate",
	run: handleVoiceStateUpdate,
});
