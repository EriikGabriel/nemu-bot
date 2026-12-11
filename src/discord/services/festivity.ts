import { prisma } from "#database"
import { createHash } from "node:crypto"
import type { Attachment, Client, Guild } from "discord.js"
import { PermissionFlagsBits } from "discord.js"
import cron from "node-cron"
import { annualDay, festivityTimezone, includesDay } from "./festivityCalendar.js"

export const iconKey = (image: string) => createHash("sha256").update(image).digest("hex")
const maxImageSize = 256 * 1024
const queues = new Map<string, Promise<unknown>>()
export async function withFestivityLock<T>(guildId: string, run: () => Promise<T>) {
  const previous = queues.get(guildId) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(run)
  queues.set(guildId,next)
  try { return await next } finally { if (queues.get(guildId) === next) queues.delete(guildId) }
}

// Copia o arquivo para o banco: URLs de anexos do Discord expiram.
async function downloadImage(url: string) {
  const parsed = new URL(url)
  if (parsed.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(parsed.hostname)) throw new Error("Envie a imagem como anexo do Discord.")
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" })
  if (!response.ok || !response.body) throw new Error("Não foi possível baixar a imagem.")
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > maxImageSize) throw new Error("Use uma imagem PNG ou JPEG de até 256 KB.")
      parts.push(chunk.value)
    }
  } finally { await reader.cancel() }
  const bytes = Buffer.concat(parts)
  const png = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  if (!png && !jpeg) throw new Error("Use uma imagem estática PNG ou JPEG.")
  return `data:image/${png ? "png" : "jpeg"};base64,${bytes.toString("base64")}`
}
export async function readIcon(attachment: Attachment) {
  if (attachment.size > maxImageSize || !attachment.width || !attachment.height) throw new Error("Envie uma imagem PNG ou JPEG de até 256 KB, preferencialmente quadrada (512×512).")
  return downloadImage(attachment.url)
}
export async function ensureDefaultIcon(guild: Guild) {
  const settings = await prisma.festivitySettings.findUnique({ where: { guildId: guild.id }, select: { defaultKey: true } })
  if (settings?.defaultKey) return
  const fresh = await guild.fetch()
  const url = fresh.iconURL({ extension: "png", size: 256 })
  if (!url) throw new Error("Defina primeiro um ícone padrão com /festivity default.")
  const image = await downloadImage(url)
  await prisma.festivitySettings.upsert({ where: { guildId: guild.id }, create: { guildId: guild.id, defaultImage: image, defaultKey: iconKey(image) }, update: { defaultImage: image, defaultKey: iconKey(image) } })
}
export async function syncFestivity(guild: Guild, now = new Date()) {
  const settings = await prisma.festivitySettings.findUnique({ where: { guildId: guild.id }, select: {
    defaultKey:true, previewUntil:true, appliedKey:true, appliedIcon:true,
  } })
  if (!settings?.defaultKey) return "Defina um ícone padrão antes de ativar o calendário."
  const festivities = await prisma.festivity.findMany({ where: { guildId: guild.id }, select: { id:true, name:true, startDay:true, endDay:true, updatedAt:true } })
  const day = annualDay(now)
  const active = festivities.find(item => includesDay(item.startDay,item.endDay,day))
  const preview = settings.previewUntil && settings.previewUntil > now
  const key = preview ? `preview:${settings.previewUntil!.toISOString()}` : active ? `${active.id}:${active.updatedAt.toISOString()}` : `default:${settings.defaultKey}`
  const fresh = await guild.fetch()
  const me = await fresh.members.fetchMe()
  if (!me.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error("O bot precisa da permissão Gerenciar servidor para alterar o ícone.")
  if (settings.appliedKey !== key || settings.appliedIcon !== fresh.icon) {
    const images = await prisma.festivitySettings.findUniqueOrThrow({ where:{guildId:guild.id}, select:{defaultImage:true,previewImage:true} })
    const image = preview ? images.previewImage : active ? (await prisma.festivity.findUniqueOrThrow({where:{id:active.id},select:{image:true}})).image : images.defaultImage
    if (!image) throw new Error("Imagem do calendário ausente. Configure novamente o ícone padrão ou teste.")
    const updated = await fresh.setIcon(image, "Calendário de festividades")
    await prisma.festivitySettings.update({ where: { guildId: guild.id }, data: { appliedKey: key, appliedIcon: updated.icon } })
  }
  if (!preview && settings.previewUntil) await prisma.festivitySettings.update({ where: { guildId: guild.id }, data: { previewImage: null, previewUntil: null } })
  return preview ? "Teste temporário ativo." : active ? `Ícone da festividade ${active.name} ativo.` : "Ícone padrão ativo."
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
        try { await withFestivityLock(guildId, () => syncFestivity(guild)) }
        catch (error) { console.error(`[Festivity] Erro na guilda ${guildId}:`, error) }
      }
    } catch (error) { console.error("[Festivity] Falha ao consultar o calendário:", error) }
  }
  cron.schedule("* * * * *", run, { timezone: festivityTimezone, noOverlap: true })
  await run()
}
