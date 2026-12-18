import { saoPaulo } from "@lib/saoPauloCalendar.js";
import type { Client } from "discord.js";
import cron from "node-cron";
import { prisma } from "#database";
import { birthdayMembers } from "./birthdayMembers.js";
import {
	defaultBirthdayMessage,
	defaultBotBirthdayMessage,
	renderBirthdayMessage,
} from "./birthdayMessages.js";
import { syncBirthdayRoles } from "./birthdayRoles.js";

export const birthdayTimezone = saoPaulo;

export function birthdayDate(now = new Date()) {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: birthdayTimezone,
		day: "numeric",
		month: "numeric",
	}).formatToParts(now);
	return {
		day: Number(parts.find((part) => part.type === "day")!.value),
		month: Number(parts.find((part) => part.type === "month")!.value),
	};
}

export async function announceBirthdays(
	client: Client,
	guildId: string,
	day: number,
	month: number,
	test = false,
) {
	const config = await prisma.guildConfig.findUnique({ where: { guildId } });
	if (!config?.birthdayChannelId) {
		throw new Error(
			"Configure o canal com /birthday channel antes de anunciar.",
		);
	}
	const guild = await client.guilds.fetch(guildId);
	const channel = await guild.channels.fetch(config.birthdayChannelId);
	if (!channel?.isTextBased() || !channel.isSendable()) {
		throw new Error(
			"O canal de aniversários não existe ou não permite mensagens.",
		);
	}
	const members = await birthdayMembers(guild, day, month);
	const botId = client.user?.id;
	const bot = members.find((member) => member.id === botId);
	const others = members.filter((member) => member.id !== botId);
	const prefix = test ? `[TESTE ${day}/${month}] ` : "";

	if (bot) {
		await channel.send({
			content:
				prefix +
				renderBirthdayMessage(
					config.birthdayBotMessage ?? defaultBotBirthdayMessage,
					bot,
					guild.name,
					day,
					month,
				),
			allowedMentions: { parse: [], users: [] },
		});
	}

	if (
		config.birthdayMessage &&
		config.birthdayMessage !== defaultBirthdayMessage
	) {
		for (const member of others) {
			await channel.send({
				content:
					prefix +
					renderBirthdayMessage(
						config.birthdayMessage,
						member,
						guild.name,
						day,
						month,
					),
				allowedMentions: { parse: [], users: test ? [] : [member.id] },
			});
		}

		return members.length;
	}

	// Divide mensagens para respeitar o limite de caracteres do Discord.
	for (let offset = 0; offset < others.length; offset += 40) {
		const batch = others.slice(offset, offset + 40).map((member) => member.id);
		const mentions = batch.map((id) => `<@${id}>`).join(", ");
		await channel.send({
			content: prefix + defaultBirthdayMessage.replace("{user}", mentions),
			allowedMentions: { parse: [], users: test ? [] : batch },
		});
	}

	return members.length;
}

let started = false;

export function startBirthdayAnnounceJob(client: Client) {
	if (started) return;
	started = true;
	cron.schedule(
		"0 0 * * *",
		async () => {
			try {
				const { day, month } = birthdayDate();
				const configs = await prisma.guildConfig.findMany({
					where: { birthdayChannelId: { not: null } },
					select: { guildId: true },
				});

				for (const { guildId } of configs) {
					if (!client.guilds.cache.has(guildId)) continue;

					try {
						await announceBirthdays(client, guildId, day, month);
					} catch (error) {
						console.error(
							`Erro ao anunciar aniversários na guilda ${guildId}:`,
							error,
						);
					}
				}
			} catch (error) {
				console.error("Erro na rotina de aniversários:", error);
			}
		},
		{ timezone: birthdayTimezone, noOverlap: true },
	);
	const reconcileRoles = async () => {
		try {
			const { day, month } = birthdayDate();
			const configs = await prisma.guildConfig.findMany({
				where: {
					OR: [
						{ birthdayRoleId: { not: null } },
						{ birthdayRoleGrants: { some: {} } },
					],
				},
				select: { guildId: true },
			});

			for (const { guildId } of configs) {
				const guild = client.guilds.cache.get(guildId);
				if (!guild) continue;

				try {
					await syncBirthdayRoles(guild, day, month);
				} catch (error) {
					console.error(
						"[Birthday] Falha ao sincronizar cargos",
						guildId,
						error,
					);
				}
			}
		} catch (error) {
			console.error("[Birthday] Falha ao consultar cargos temporários", error);
		}
	};
	cron.schedule("* * * * *", reconcileRoles, {
		timezone: birthdayTimezone,
		noOverlap: true,
	});
	void reconcileRoles();
	console.log(
		`Anúncios de aniversário agendados para 00:00 (${birthdayTimezone})`,
	);
}
