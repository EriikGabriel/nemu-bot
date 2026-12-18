import { startBirthdayAnnounceJob } from "@features/birthday/birthdayAnnounce.js";
import { startCinemaJob } from "@features/cinema/publication.js";
import { startCodegolfJob } from "@features/dev/codegolf.js";
import { startFestivityJob } from "@features/festivity/festivity.js";
import { startNemuPresence } from "@features/nemu/presence.js";
import { startSidequestJob } from "@features/sidequest/sidequest.js";
import { startSidequestTracking } from "@features/sidequest/sidequestPresence.js";
import { reconcile } from "@features/tempvoice/roomLifecycle.js";
import { type Client, Events } from "discord.js";
import { createEvent } from "#base";
import { prisma } from "#database";

export default createEvent({
	name: "ready",
	event: Events.ClientReady,
	once: true,

	async run(client: Client<true>) {
		startNemuPresence(client);
		startBirthdayAnnounceJob(client);
		startCodegolfJob(client);
		startSidequestJob(client);
		startSidequestTracking(client);
		await startCinemaJob(client);
		await startFestivityJob(client);
		await reconcile(client);
		// Sincroniza as configurações de todas as guildas quando o bot inicia
		const guilds = client.guilds.cache;

		console.log(`🔄 Sincronizando configurações de ${guilds.size} guildas...`);

		for (const guildId of guilds.keys()) {
			await prisma.guildConfig.upsert({
				where: { guildId },
				create: { guildId },
				update: {},
			});
		}

		console.log(`✓ Configurações sincronizadas para todas as guildas`);
	},
});
