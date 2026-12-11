import { createEvent } from "#base"
import { prisma } from "#database"
import { Client, Events } from "discord.js"
import { startCinemaJob } from "../services/cinema.js"
import { startFestivityJob } from "../services/festivity.js"
import { reconcile } from "../services/tempvoice.js"
import { startBirthdayAnnounceJob } from "../jobs/birthdayAnnounce.js"

export default createEvent({
  name: "ready",
  event: Events.ClientReady,
  once: true,

  async run(client: Client<true>) {
    startBirthdayAnnounceJob(client)
    await startCinemaJob(client)
    await startFestivityJob(client)
    await reconcile(client)
    // Sincroniza as configurações de todas as guildas quando o bot inicia
    const guilds = client.guilds.cache

    console.log(`🔄 Sincronizando configurações de ${guilds.size} guildas...`)

    for (const [guildId, _] of guilds) {
      await prisma.guildConfig.upsert({
        where: { guildId },
        create: { guildId },
        update: {},
      })
    }

    console.log(`✓ Configurações sincronizadas para todas as guildas`)
  },
})
