import { prisma } from "#database"
import type { Client, Guild } from "discord.js"
import { PermissionFlagsBits } from "discord.js"
import cron from "node-cron"
import type { Prisma } from "@database/prisma/client.js"
import { createKeyedQueue } from "@lib/keyedQueue.js"
import { annualDay, festivityTimezone, includesDay, overlaps, parseAnnualDate } from "./festivityCalendar.js"
import { readIcon } from "@shared/guildIcon.js"
import { birthdayMemberIds } from "@features/birthday/birthdayMembers.js"

export const withFestivityLock = createKeyedQueue()

export function saveFestivitySettings(
  guildId: string,
  settings: Omit<Prisma.FestivitySettingsCreateInput, "guildId">,
) {
  return prisma.festivitySettings.upsert({
    where: { guildId },
    create: { guildId, ...settings },
    update: settings,
    select: { guildId: true },
  })
}

export async function ensureDefaultName(guild: Guild) {
  const where = { guildId: guild.id }
  const settings = await prisma.festivitySettings.findUnique({ where, select: { defaultName: true } })
  if (settings?.defaultName) return
  const { name } = await guild.fetch()
  await saveFestivitySettings(guild.id, { defaultName: name })
}

export async function saveFestivity(
  guild: Guild,
  input: { name: string; start: string; end: string; serverName?: string | null; imageUrl?: string },
  { id, createOnly }: { id?: string; createOnly?: boolean } = {},
) {
  const name = input.name.trim()
  const serverName = input.serverName?.trim() || null
  if (!name || name.length > 80) throw new Error("Informe um nome de festividade com 1 a 80 caracteres.")
  if (serverName && (serverName.length < 2 || serverName.length > 100))
    throw new Error("O nome do servidor deve ter de 2 a 100 caracteres.")
  const range = { startDay: parseAnnualDate(input.start.trim()), endDay: parseAnnualDate(input.end.trim()) }
  const guildId = guild.id
  const entries = await prisma.festivity.findMany({
    where: { guildId },
    select: { id: true, name: true, startDay: true, endDay: true },
  })
  const current = id ? entries.find((item) => item.id === id) : entries.find((item) => item.name === name)
  if (id && !current) throw new Error("Essa festividade já foi removida. Abra /festivity panel.")
  if (createOnly && current)
    throw new Error("Já existe uma festividade com esse nome. Use a opção Editar para atualizá-la.")
  const others = entries.filter((item) => item.id !== current?.id)
  if (others.some((item) => item.name === name)) throw new Error("Já existe uma festividade com esse nome.")
  if (others.some((item) => overlaps(range, item)))
    throw new Error("Este período coincide com outra festividade. Ajuste as datas antes de salvar.")
  if (!current && entries.length >= 30) throw new Error("O limite é de 30 festividades por servidor.")
  const image = input.imageUrl?.trim() ? await readIcon(input.imageUrl.trim()) : undefined
  if (!current && !image) throw new Error("Envie o link da imagem para criar a festividade.")
  const data = { name, ...range, serverName }
  if (serverName) await ensureDefaultName(guild)
  else await saveFestivitySettings(guild.id, {})
  if (current)
    return prisma.festivity.update({ where: { id: current.id, guildId }, data: { ...data, image } })
  if (createOnly) return prisma.festivity.create({ data: { guildId, ...data, image: image! } })
  return prisma.festivity.upsert({
    where: { guildId_name: { guildId, name } },
    create: { guildId, ...data, image: image! },
    update: { ...data, image },
  })
}

export async function syncFestivity(guild: Guild, now = new Date()) {
  const settings = await prisma.festivitySettings.findUnique({
    where: { guildId: guild.id },
    select: {
      defaultKey: true,
      defaultName: true,
      previewName: true,
      previewUntil: true,
      appliedKey: true,
      appliedIcon: true,
      birthdayKey: true,
    },
  })
  if (!settings) return "Cadastre uma festividade para começar a usar o calendário."
  const festivities = await prisma.festivity.findMany({
    where: { guildId: guild.id },
    select: { id: true, name: true, startDay: true, endDay: true, updatedAt: true, serverName: true },
  })
  const day = annualDay(now)
  const active = festivities.find((item) => includesDay(item.startDay, item.endDay, day))
  const preview = settings.previewUntil && settings.previewUntil > now
  const birthday =
    !!settings.birthdayKey && (await birthdayMemberIds(guild, day % 32, Math.floor(day / 32), 1)).length > 0
  const key = birthday
    ? `birthday:${settings.birthdayKey}`
    : preview
      ? `preview:${settings.previewUntil!.toISOString()}`
      : active
        ? `${active.id}:${active.updatedAt.toISOString()}`
        : `default:${settings.defaultKey ?? "none"}`
  const hasIcon = !!(birthday || preview || active || settings.defaultKey)
  const name = (preview ? settings.previewName : active?.serverName) ?? settings.defaultName
  const fresh = await guild.fetch()
  const me = await fresh.members.fetchMe()
  if (!me.permissions.has(PermissionFlagsBits.ManageGuild))
    throw new Error("O bot precisa da permissão Gerenciar servidor para alterar o nome ou o ícone.")
  const changeName = !!name && fresh.name !== name
  const changeIcon = hasIcon
    ? settings.appliedKey !== key || settings.appliedIcon !== fresh.icon
    : fresh.icon !== null

  if (changeName || changeIcon) {
    let icon: string | null | undefined

    if (changeIcon) {
      if (!hasIcon) {
        icon = null
      } else if (birthday) {
        const images = await prisma.festivitySettings.findUniqueOrThrow({
          where: { guildId: guild.id },
          select: { birthdayImage: true },
        })
        icon = images.birthdayImage ?? undefined
      } else if (active && !preview) {
        icon = (
          await prisma.festivity.findUniqueOrThrow({ where: { id: active.id }, select: { image: true } })
        ).image
      } else {
        const images = await prisma.festivitySettings.findUniqueOrThrow({
          where: { guildId: guild.id },
          select: { defaultImage: true, previewImage: true },
        })
        icon = (preview ? images.previewImage : images.defaultImage) ?? undefined
      }

      if (icon === undefined)
        throw new Error("Imagem do calendário ausente. Configure novamente o ícone do evento ou o padrão.")
    }

    const updated = await fresh.edit({
      name: changeName ? name : undefined,
      icon,
      reason: "Calendário de festividades",
    })

    if (changeIcon) {
      await prisma.festivitySettings.update({
        where: { guildId: guild.id },
        data: { appliedKey: key, appliedIcon: updated.icon },
      })
    }
  }

  if (!preview && settings.previewUntil)
    await prisma.festivitySettings.update({
      where: { guildId: guild.id },
      data: { previewImage: null, previewName: null, previewUntil: null },
    })

  if (birthday) return "Ícone de aniversário ativo até o fim do dia em São Paulo."
  return preview
    ? "Teste temporário ativo."
    : active
      ? `Visual da festividade ${active.name} ativo.`
      : settings.defaultKey
        ? "Visual padrão ativo."
        : "Servidor sem ícone."
}

let started = false

export async function startFestivityJob(client: Client) {
  if (started) return
  started = true
  const run = async () => {
    try {
      const settings = await prisma.festivitySettings.findMany({ select: { guildId: true } })

      for (const { guildId } of settings) {
        const guild = client.guilds.cache.get(guildId)
        if (!guild) continue

        try {
          await withFestivityLock(guildId, () => syncFestivity(guild))
        } catch (error) {
          console.error(`[Festivity] Erro na guilda ${guildId}:`, error)
        }
      }
    } catch (error) {
      console.error("[Festivity] Falha ao consultar o calendário:", error)
    }
  }
  cron.schedule("* * * * *", run, { timezone: festivityTimezone, noOverlap: true })
  await run()
}
