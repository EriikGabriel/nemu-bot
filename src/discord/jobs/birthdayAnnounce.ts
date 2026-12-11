import { prisma } from "#database"
import { Client } from "discord.js"
import cron from "node-cron"

export const birthdayTimezone = "America/Sao_Paulo"

export function birthdayDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: birthdayTimezone,
    day: "numeric",
    month: "numeric",
  }).formatToParts(now)
  return {
    day: Number(parts.find((part) => part.type === "day")!.value),
    month: Number(parts.find((part) => part.type === "month")!.value),
  }
}

export async function announceBirthdays(
  client: Client,
  guildId: string,
  day: number,
  month: number,
  test = false,
) {
  const config = await prisma.guildConfig.findUnique({ where: { guildId } })
  if (!config?.birthdayChannelId) {
    throw new Error("Configure o canal com /birthday channel antes de anunciar.")
  }
  const guild = await client.guilds.fetch(guildId)
  const channel = await guild.channels.fetch(config.birthdayChannelId)
  if (!channel?.isTextBased() || !channel.isSendable()) {
    throw new Error("O canal de aniversários não existe ou não permite mensagens.")
  }
  const birthdays = await prisma.birthday.findMany({ where: { day, month } })
  const members: string[] = []
  for (const birthday of birthdays) {
    try {
      await guild.members.fetch(birthday.userId)
      members.push(birthday.userId)
    } catch (error) {
      // Unknown Member: o cadastro pode pertencer a outro servidor.
      if ((error as { code?: number }).code !== 10007) throw error
    }
  }
  if (!members.length) return 0

  // Divide mensagens para respeitar o limite de caracteres do Discord.
  for (let offset = 0; offset < members.length; offset += 40) {
    const batch = members.slice(offset, offset + 40)
    const mentions = batch.map((id) => `<@${id}>`).join(", ")
    await channel.send({
      content: `${test ? `[TESTE ${day}/${month}] ` : ""}🎉 Feliz aniversário ${mentions}! Parabéns pelo seu dia! 🎂`,
      allowedMentions: { parse: [], users: test ? [] : batch },
    })
  }
  return members.length
}

let started = false
export function startBirthdayAnnounceJob(client: Client) {
  if (started) return
  started = true
  cron.schedule("0 0 * * *", async () => {
    try {
      const { day, month } = birthdayDate()
      const configs = await prisma.guildConfig.findMany({
        where: { birthdayChannelId: { not: null } },
        select: { guildId: true },
      })
      for (const { guildId } of configs) {
        if (!client.guilds.cache.has(guildId)) continue
        try {
          await announceBirthdays(client, guildId, day, month)
        } catch (error) {
          console.error(`Erro ao anunciar aniversários na guilda ${guildId}:`, error)
        }
      }
    } catch (error) {
      console.error("Erro na rotina de aniversários:", error)
    }
  }, { timezone: birthdayTimezone, noOverlap: true })
  console.log(`Anúncios de aniversário agendados para 00:00 (${birthdayTimezone})`)
}
