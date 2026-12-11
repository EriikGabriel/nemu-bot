import { ApplicationCommandType } from "discord.js";
import { createCommand } from "#base";

export const command = createCommand({
	name: "tempvoice",
	description: "Gerenciar canais de voz temporários",
	type: ApplicationCommandType.ChatInput,
  defaultMemberPermissions: ["ManageChannels"],
  dmPermission: false,
});
