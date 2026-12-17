import { command } from "@commands/tempvoice/command.js";
import { ChannelType } from "discord.js";

export const guildChannelTypes = [
	ChannelType.GuildAnnouncement,
	ChannelType.GuildForum,
	ChannelType.GuildText,
	ChannelType.GuildVoice,
] as const;

export default command.group({
	name: "join",
	description:
		"Gerenciar os canais de entrada para canais temporários — Apenas administradores",
});
