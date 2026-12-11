import { prisma } from "#database"
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Guild, GuildMember, PermissionFlagsBits as P, OverwriteType, VoiceChannel, Client } from "discord.js"
import type { OverwriteResolvable } from "discord.js"

export const privacyModes = ["OPEN", "CLOSED", "HIDDEN"] as const
export type Privacy = typeof privacyModes[number]
export const privacyLabels = { OPEN: "Aberta", CLOSED: "Fechada", HIDDEN: "Oculta" }
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const locks = new Map<string, Promise<unknown>>()
const joined = new Map<string, Map<string, number>>()

export async function serialize<T>(key: string, work: () => Promise<T>): Promise<T> {
  const previous = locks.get(key) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(work)
  locks.set(key, next)
  try { return await next } finally { if (locks.get(key) === next) locks.delete(key) }
}
export function noteJoin(channelId: string, userId: string) {
  const times = joined.get(channelId) ?? new Map<string, number>()
  if (!times.has(userId)) times.set(userId, Date.now())
  joined.set(channelId, times)
}
export function noteLeave(channelId: string, userId: string) { joined.get(channelId)?.delete(userId) }
export function cancelDeletion(channelId: string) {
  clearTimeout(timers.get(channelId)); timers.delete(channelId)
}

export function accessOverwrites(guild: Guild, ownerId: string, privacy: string, access: {userId: string; kind: string}[]): OverwriteResolvable[] {
  const result: OverwriteResolvable[] = []
  const restricted = privacy !== "OPEN"
  // Explicitly constrain ordinary roles: role-level allows override @everyone denies.
  for (const role of guild.roles.cache.values()) {
    const moderator = role.permissions.has(P.ManageChannels) || role.permissions.has(P.Administrator)
    const allowed: Record<string, boolean> = moderator ? { ViewChannel: true, Connect: true, SendMessages: true } : {
      ViewChannel: privacy !== "HIDDEN", Connect: !restricted,
    }
    result.push({ id: role.id, type: OverwriteType.Role, ...permissionBits(allowed) })
  }
  for (const entry of access) {
    const allowed = entry.kind === "ALLOW"
    result.push({ id: entry.userId, type: OverwriteType.Member, ...permissionBits({ ViewChannel: allowed, Connect: allowed, SendMessages: allowed }) })
  }
  for (const id of new Set([ownerId, guild.client.user.id])) {
    result.push({ id, type: OverwriteType.Member, allow: [P.ViewChannel, P.Connect, P.SendMessages, P.ReadMessageHistory], deny: id === ownerId && id !== guild.client.user.id ? [P.ManageChannels, P.ManageRoles] : [] })
  }
  if (result.length > 100) throw new Error("Esta sala excederia o limite de 100 permissões individuais/cargos do Discord.")
  return result
}
function permissionBits(values: Record<string, boolean>) {
  const allow: bigint[] = [], deny: bigint[] = []
  for (const [key, value] of Object.entries(values)) (value ? allow : deny).push(P[key as keyof typeof P])
  return { allow, deny }
}
export async function applyAccess(channel: VoiceChannel) {
  const record = await prisma.tempVoiceChannel.findUniqueOrThrow({ where: { channelId: channel.id }, include: { access: true } })
  await channel.permissionOverwrites.set(accessOverwrites(channel.guild, record.ownerId, record.privacy, record.access))
}
export async function authorize(member: GuildMember, channelId: string, expectedOwner?: string) {
  const record = await prisma.tempVoiceChannel.findUnique({ where: { channelId }, include: { access: true } })
  if (!record) throw new Error("Esta sala temporária não existe mais.")
  if (expectedOwner && record.ownerId !== expectedOwner) throw new Error("O dono mudou. Abra o painel novamente.")
  const system = await prisma.tempVoiceSystem.findUnique({ where: { id: record.systemId } })
  if (system?.guildId !== member.guild.id) throw new Error("Sala de outro servidor.")
  if (record.ownerId !== member.id && !member.permissions.has(P.ManageChannels)) throw new Error("Somente o dono ou quem tem Gerenciar canais pode alterar esta sala.")
  const channel = await member.guild.channels.fetch(channelId)
  if (!(channel instanceof VoiceChannel)) throw new Error("Canal de voz indisponível.")
  return { record, channel }
}
export async function panel(channel: VoiceChannel) {
  const record = await prisma.tempVoiceChannel.findUniqueOrThrow({ where: { channelId: channel.id }, include: { access: true } })
  const list = (kind: string) => record.access.filter(x => x.kind === kind).map(x => `<@${x.userId}>`).join(", ") || "Nenhum"
  const buttons = [ ["config", "Configurar"], ["privacy", "Privacidade"], ["invite", "Convidar"], ["revoke", "Revogar convite"], ["block", "Bloquear"], ["unblock", "Desbloquear"], ["kick", "Remover da sala"], ["transfer", "Transferir dono"] ]
  const rows = [buttons.slice(0,4), buttons.slice(4)].map(items => new ActionRowBuilder<ButtonBuilder>().addComponents(items.map(([action,label]) => new ButtonBuilder().setCustomId(`tv/${channel.id}/${action}`).setLabel(label).setStyle(ButtonStyle.Secondary))))
  return { content: `🎙️ **${channel.name}**\nDono: <@${record.ownerId}>\nPrivacidade: ${privacyLabels[record.privacy as Privacy]} · Limite: ${channel.userLimit || "sem limite"}\nConvidados: ${list("ALLOW")}\nBloqueados: ${list("BLOCK")}\nUse /room panel para reabrir.`, components: rows, allowedMentions: { parse: [] as never[] } }
}
export async function refreshPanel(channel: VoiceChannel) {
  const record = await prisma.tempVoiceChannel.findUnique({ where: { channelId: channel.id } })
  if (!record) return
  const payload = await panel(channel)
  if (record.panelMessageId) {
    try { const message = await channel.messages.fetch(record.panelMessageId); await message.edit(payload); return }
    catch (error) { if ((error as {code?:number}).code !== 10008) throw error }
  }
  const message = await channel.send(payload)
  await prisma.tempVoiceChannel.update({ where: { channelId: channel.id }, data: { panelMessageId: message.id } })
}
export async function transferOwner(channel: VoiceChannel, userId: string) {
  await prisma.$transaction([
    prisma.tempVoiceAccess.deleteMany({ where: { channelId: channel.id, userId } }),
    prisma.tempVoiceChannel.update({ where: { channelId: channel.id }, data: { ownerId: userId } }),
  ])
  await applyAccess(channel)
  await refreshPanel(channel)
}
export async function settleChannel(channel: VoiceChannel) {
  cancelDeletion(channel.id)
  const record = await prisma.tempVoiceChannel.findUnique({ where: { channelId: channel.id }, include: { system: true } })
  if (!record) return
  if (channel.members.size) {
    if (!channel.members.has(record.ownerId)) {
      const humans = [...channel.members.values()].filter(m => !m.user.bot).sort((a,b) => (joined.get(channel.id)?.get(a.id) ?? Infinity) - (joined.get(channel.id)?.get(b.id) ?? Infinity) || (BigInt(a.id)<BigInt(b.id) ? -1 : 1))
      if (humans[0]) await transferOwner(channel, humans[0].id)
    }
    await prisma.tempVoiceChannel.update({ where: { channelId: channel.id }, data: { lastActiveAt: new Date() } })
    return
  }
  const elapsed = Date.now() - record.lastActiveAt.getTime()
  const delay = Math.max(0, record.system.deleteDelay * 1000 - elapsed)
  const remove = async () => serialize(`room:${channel.id}`, async () => {
    timers.delete(channel.id)
    const current = await channel.guild.channels.fetch(channel.id).catch(error => {
      if (error.code === 10003) return null
      throw error
    })
    if (current instanceof VoiceChannel && current.members.size) return
    if (current) await current.delete("Sala temporária vazia")
    await prisma.tempVoiceChannel.deleteMany({ where: { channelId: channel.id } })
    joined.delete(channel.id)
  })
  // Always defer, so callers already holding the room lock can finish.
  const timer = setTimeout(() => void remove().catch(error => console.error("[TempVoice] Exclusão falhou", error)), delay)
  timer.unref(); timers.set(channel.id, timer)
}
export async function reconcile(client: Client) {
  const records = await prisma.tempVoiceChannel.findMany({ include: { system: true } })
  for (const record of records) {
    const guild = client.guilds.cache.get(record.system.guildId)
    if (!guild) continue
    try {
      const channel = await guild.channels.fetch(record.channelId)
      if (!(channel instanceof VoiceChannel)) {
        await prisma.tempVoiceChannel.deleteMany({ where: { channelId: record.channelId } }); continue
      }
      await serialize(`room:${channel.id}`, async () => { await applyAccess(channel); await settleChannel(channel); await refreshPanel(channel) })
    } catch (error) {
      if ((error as {code?:number}).code === 10003) await prisma.tempVoiceChannel.deleteMany({ where: { channelId: record.channelId } })
      else console.error("[TempVoice] Reconciliação falhou", record.channelId, error)
    }
  }
}
