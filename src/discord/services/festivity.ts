import { prisma } from "#database"
import { createHash } from "node:crypto"
import type { Client, Guild } from "discord.js"
import { PermissionFlagsBits } from "discord.js"
import cron from "node-cron"
import sharp from "sharp"
import { annualDay, festivityTimezone, includesDay } from "./festivityCalendar.js"

export const iconKey = (image: string) => createHash("sha256").update(image).digest("hex")
const maxDownloadSize = 10 * 1024 * 1024
const maxImageSize = 256 * 1024
const queues = new Map<string, Promise<unknown>>()
export async function withFestivityLock<T>(guildId: string, run: () => Promise<T>) {
  const previous = queues.get(guildId) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(run)
  queues.set(guildId,next)
  try { return await next } finally { if (queues.get(guildId) === next) queues.delete(guildId) }
}

// Copia o arquivo para o banco: URLs de anexos do Discord expiram.
export async function readIcon(url: string) {
  const parsed = URL.canParse(url) ? new URL(url) : null
  if (parsed?.protocol !== "https:" || !["cdn.discordapp.com", "media.discordapp.net"].includes(parsed.hostname)
    || parsed.username || parsed.password || parsed.port) {
    throw new Error("Use o link direto da imagem no CDN do Discord. Abra a imagem e selecione Copiar link.")
  }
  let response: Response
  try {
    response = await fetch(parsed, { signal: AbortSignal.timeout(15000), redirect: "error" })
  } catch {
    throw new Error("Não foi possível abrir o link da imagem. Copie um link novo no Discord e tente novamente.")
  }
  if (!response.ok || !response.body) throw new Error("Não foi possível baixar a imagem. Se o link expirou, copie um link novo no Discord.")
  const reader = response.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      size += chunk.value.byteLength
      if (size > maxDownloadSize) throw new Error("Use uma imagem PNG, JPEG ou WebP de até 10 MB.")
      parts.push(chunk.value)
    }
  } finally { await reader.cancel() }
  const bytes = Buffer.concat(parts)
  const png = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
  const webp = bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP"
  if (!png && !jpeg && !webp) throw new Error("Use uma imagem PNG, JPEG ou WebP.")
  if (webp || bytes.length > maxImageSize) {
    // A API de ícones aceita PNG. Em imagens animadas, usa o primeiro quadro.
    let converted: Buffer
    try {
      converted = await sharp(bytes, { pages: 1, limitInputPixels: 4096 * 4096 })
        .autoOrient()
        .resize(512, 512, { fit: "inside", withoutEnlargement: true })
        .png({ palette: true })
        .toBuffer()
    } catch {
      throw new Error("Não foi possível converter a imagem. Use um arquivo válido de até 16 megapixels.")
    }
    if (converted.length > maxImageSize) {
      converted = await sharp(converted).resize(384, 384, { fit: "inside" }).png({ palette: true }).toBuffer()
    }
    return `data:image/png;base64,${converted.toString("base64")}`
  }
  return `data:image/${png ? "png" : "jpeg"};base64,${bytes.toString("base64")}`
}
export async function ensureDefaultIcon(guild: Guild) {
  const settings = await prisma.festivitySettings.findUnique({ where: { guildId: guild.id }, select: { defaultKey: true } })
  if (settings?.defaultKey) return
  const fresh = await guild.fetch()
  const url = fresh.iconURL({ extension: "png", size: 256 })
  if (!url) throw new Error("Defina primeiro um ícone padrão com /festivity default.")
  const image = await readIcon(url)
  await prisma.festivitySettings.upsert({ where: { guildId: guild.id }, create: { guildId: guild.id, defaultImage: image, defaultKey: iconKey(image) }, update: { defaultImage: image, defaultKey: iconKey(image) } })
}
export async function ensureDefaultName(guild: Guild) {
  const where = { guildId: guild.id }
  const settings = await prisma.festivitySettings.findUnique({ where, select: { defaultName: true } })
  if (settings?.defaultName) return
  const { name } = await guild.fetch()
  await prisma.festivitySettings.upsert({
    where, create: { ...where, defaultName: name }, update: { defaultName: name },
  })
}

export async function syncFestivity(guild: Guild, now = new Date()) {
  const settings = await prisma.festivitySettings.findUnique({ where: { guildId: guild.id }, select: {
    defaultKey:true, defaultName:true, previewName:true, previewUntil:true, appliedKey:true, appliedIcon:true,
  } })
  if (!settings) return "Configure o padrão com /festivity default."
  const festivities = await prisma.festivity.findMany({ where: { guildId: guild.id }, select: { id:true, name:true, startDay:true, endDay:true, updatedAt:true, serverName:true } })
  const day = annualDay(now)
  const active = festivities.find(item => includesDay(item.startDay,item.endDay,day))
  const preview = settings.previewUntil && settings.previewUntil > now
  const key = preview ? `preview:${settings.previewUntil!.toISOString()}` : active ? `${active.id}:${active.updatedAt.toISOString()}` : `default:${settings.defaultKey}`
  const name = (preview ? settings.previewName : active?.serverName) ?? settings.defaultName
  const fresh = await guild.fetch()
  const me = await fresh.members.fetchMe()
  if (!me.permissions.has(PermissionFlagsBits.ManageGuild)) throw new Error("O bot precisa da permissão Gerenciar servidor para alterar o nome ou o ícone.")
  const changeName = !!name && fresh.name !== name
  const changeIcon = !!settings.defaultKey && (settings.appliedKey !== key || settings.appliedIcon !== fresh.icon)
  if (changeName || changeIcon) {
    let icon: string | undefined
    if (changeIcon) {
      const images = await prisma.festivitySettings.findUniqueOrThrow({ where:{guildId:guild.id}, select:{defaultImage:true,previewImage:true} })
      icon = (preview ? images.previewImage : active ? (await prisma.festivity.findUniqueOrThrow({where:{id:active.id},select:{image:true}})).image : images.defaultImage) ?? undefined
      if (!icon) throw new Error("Imagem do calendário ausente. Configure novamente o ícone padrão ou teste.")
    }
    const updated = await fresh.edit({ name: changeName ? name : undefined, icon, reason: "Calendário de festividades" })
    if (changeIcon) {
      await prisma.festivitySettings.update({ where: { guildId: guild.id }, data: { appliedKey: key, appliedIcon: updated.icon } })
    }
  }
  if (!preview && settings.previewUntil) await prisma.festivitySettings.update({ where: { guildId: guild.id }, data: { previewImage: null, previewName: null, previewUntil: null } })
  return preview ? "Teste temporário ativo." : active ? `Visual da festividade ${active.name} ativo.` : "Visual padrão ativo."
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
