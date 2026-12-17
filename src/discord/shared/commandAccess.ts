import { type BaseInteraction, PermissionFlagsBits } from "discord.js";

type CommandArea = "config" | "cinema" | "festivity";

export function canManage(interaction: BaseInteraction, area: CommandArea) {
	const guild = interaction.guild;
	if (!guild) return false;
	if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator))
		return true;

	const roles = interaction.member?.roles;
	if (!roles) return false;

	const delegated =
		area === "cinema"
			? process.env.CINEMA_ROLE_IDS
			: area === "festivity"
				? process.env.FESTIVITY_ROLE_IDS
				: undefined;
	const allowed = [process.env.MODERATOR_ROLE_IDS, delegated]
		.filter(Boolean)
		.join(",")
		.split(",");

	return allowed.some((value) => {
		const id = value.trim();
		if (!id || id === guild.id) return false;
		return Array.isArray(roles) ? roles.includes(id) : roles.cache.has(id);
	});
}
