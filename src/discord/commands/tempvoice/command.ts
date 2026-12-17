import { ApplicationCommandType } from "discord.js";
import { createCommand } from "#base";

export const command = createCommand({
	name: "tempvoice",
	description: "Gerenciar canais de voz temporários — Apenas administradores",
	defaultMemberPermissions: 0n,
	type: ApplicationCommandType.ChatInput,
	dmPermission: false,
});
