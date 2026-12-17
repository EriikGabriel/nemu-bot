import {
  RESTJSONErrorCodes,
  Routes,
  type Client,
  type Guild,
  type GuildMember,
  type OverwriteResolvable,
  OverwriteType,
  PermissionFlagsBits as P,
  VoiceChannel,
} from "discord.js"
import { prisma } from "#database"
import { createKeyedQueue } from "@lib/keyedQueue.js"
import { createRoomChannelPanel } from "./roomChannelPanel.js"

export const privacyModes = ["OPEN", "CLOSED", "HIDDEN"] as const

export type Privacy = (typeof privacyModes)[number]

export const privacyLabels = {
  OPEN: "Aberta",
  CLOSED: "Fechada",
  HIDDEN: "Oculta",
}
export const minVoiceBitrate = 8000
const pairJoinWindow = 120_000

export function isValidVoiceBitrate(value: number, maximum: number) {
  return Number.isInteger(value) && value >= minVoiceBitrate && value <= maximum
}

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const joined = new Map<string, Map<string, number>>()

export const serialize = createKeyedQueue()

export function noteJoin(channelId: string, userId: string) {
  const times = joined.get(channelId) ?? new Map<string, number>()
  if (!times.has(userId)) times.set(userId, Date.now())
  joined.set(channelId, times)
}

export function noteLeave(channelId: string, userId: string) {
  joined.get(channelId)?.delete(userId)
}

export function cancelDeletion(channelId: string) {
  clearTimeout(timers.get(channelId))
  timers.delete(channelId)
}

export function accessOverwrites(
  guild: Guild,
  ownerId: string,
  privacy: string,
  access: { userId: string; kind: string }[],
): OverwriteResolvable[] {
  const result: OverwriteResolvable[] = []
  const restricted = privacy !== "OPEN"

  // Explicitly constrain ordinary roles: role-level allows override @everyone denies.
  for (const role of guild.roles.cache.values()) {
    const moderator = role.permissions.has(P.ManageChannels) || role.permissions.has(P.Administrator)
    const allowed: Record<string, boolean> = moderator
      ? { ViewChannel: true, Connect: true, SendMessages: true }
      : {
          ViewChannel: privacy !== "HIDDEN",
          Connect: !restricted,
        }
    result.push({
      id: role.id,
      type: OverwriteType.Role,
      ...permissionBits(allowed),
    })
  }

  for (const entry of access) {
    const allowed = entry.kind === "ALLOW"
    result.push({
      id: entry.userId,
      type: OverwriteType.Member,
      ...permissionBits({
        ViewChannel: allowed,
        Connect: allowed,
        SendMessages: allowed,
      }),
    })
  }

  for (const id of new Set([ownerId, guild.client.user.id])) {
    result.push({
      id,
      type: OverwriteType.Member,
      allow: [P.ViewChannel, P.Connect, P.SendMessages, P.ReadMessageHistory],
      deny: id === ownerId && id !== guild.client.user.id ? [P.ManageChannels, P.ManageRoles] : [],
    })
  }

  if (result.length > 100)
    throw new Error("Esta sala excederia o limite de 100 permissões individuais/cargos do Discord.")
  return result
}

function permissionBits(values: Record<string, boolean>) {
  const allow: bigint[] = [],
    deny: bigint[] = []
  for (const [key, value] of Object.entries(values)) (value ? allow : deny).push(P[key as keyof typeof P])
  return { allow, deny }
}

export async function applyAccess(channel: VoiceChannel) {
  const record = await prisma.tempVoiceChannel.findUniqueOrThrow({
    where: { channelId: channel.id },
    include: { access: true },
  })
  await channel.permissionOverwrites.set(
    accessOverwrites(channel.guild, record.ownerId, record.privacy, record.access),
  )
}

export async function authorize(member: GuildMember, channelId: string, expectedOwner?: string) {
  const record = await prisma.tempVoiceChannel.findUnique({
    where: { channelId },
    include: { access: true },
  })
  if (!record) throw new Error("Esta sala temporária não existe mais.")
  if (expectedOwner && record.ownerId !== expectedOwner)
    throw new Error("O dono mudou. Abra o painel novamente.")
  const system = await prisma.tempVoiceSystem.findUnique({
    where: { id: record.systemId },
  })
  if (system?.guildId !== member.guild.id) throw new Error("Sala de outro servidor.")
  if (record.ownerId !== member.id && !member.permissions.has(P.ManageChannels))
    throw new Error("Somente o dono ou quem tem Gerenciar canais pode alterar esta sala.")
  const channel = await member.guild.channels.fetch(channelId)
  if (!(channel instanceof VoiceChannel)) throw new Error("Canal de voz indisponível.")
  return { record, channel }
}

async function syncRoomPanel(channel: VoiceChannel, publishIfMissing: boolean) {
  const record = await prisma.tempVoiceChannel.findUnique({
    where: { channelId: channel.id },
    select: {
      panelMessageId: true,
      gameArtworkUrl: true,
      pairTopic: true,
      pairTechnology: true,
      pairGoal: true,
      pairUrl: true,
    },
  })
  if (!record) return

  const where = { channelId: channel.id, panelMessageId: record.panelMessageId }
  const payload = createRoomChannelPanel(
    channel.id,
    channel.guild.client.user.displayAvatarURL(),
    record.gameArtworkUrl,
    record,
  )

  if (record.panelMessageId) {
    try {
      // Converting legacy messages to Components V2 requires a literal null for content.
      await channel.client.rest.patch(Routes.channelMessage(channel.id, record.panelMessageId), {
        body: {
          content: null,
          embeds: [],
          flags: payload.flags,
          components: payload.components.map((component) => component.toJSON()),
          allowed_mentions: payload.allowedMentions,
        },
      })
      return
    } catch (error) {
      if ((error as { code?: number }).code !== RESTJSONErrorCodes.UnknownMessage) throw error
    }
  }

  if (!publishIfMissing) {
    if (record.panelMessageId)
      await prisma.tempVoiceChannel.updateMany({ where, data: { panelMessageId: null } })
    return
  }

  const message = await channel.send(payload)

  try {
    const result = await prisma.tempVoiceChannel.updateMany({ where, data: { panelMessageId: message.id } })
    if (result.count) return
  } catch (error) {
    await message
      .delete()
      .catch((cause) => console.error("[TempVoice] Falha ao desfazer publicação", channel.id, cause))
    throw error
  }

  await message.delete()
}

export function publishRoomPanel(channel: VoiceChannel) {
  return serialize(`room:${channel.id}`, () => syncRoomPanel(channel, true))
}

export async function transferOwner(channel: VoiceChannel, userId: string) {
  await prisma.$transaction([
    prisma.tempVoiceAccess.deleteMany({
      where: { channelId: channel.id, userId },
    }),
    prisma.tempVoiceChannel.update({
      where: { channelId: channel.id },
      data: { ownerId: userId },
    }),
  ])
  await applyAccess(channel)
}

export async function settleChannel(channel: VoiceChannel) {
  cancelDeletion(channel.id)
  const record = await prisma.tempVoiceChannel.findUnique({
    where: { channelId: channel.id },
    include: { system: true },
  })
  if (!record) return

  if (channel.members.size) {
    if (!channel.members.has(record.ownerId)) {
      const humans = [...channel.members.values()]
        .filter((m) => !m.user.bot)
        .sort(
          (a, b) =>
            (joined.get(channel.id)?.get(a.id) ?? Infinity) -
              (joined.get(channel.id)?.get(b.id) ?? Infinity) || (BigInt(a.id) < BigInt(b.id) ? -1 : 1),
        )
      if (humans[0]) await transferOwner(channel, humans[0].id)
    }

    await prisma.tempVoiceChannel.update({
      where: { channelId: channel.id },
      data: {
        lastActiveAt: new Date(),
        pairStartedAt: record.pairTopic && !record.pairStartedAt ? new Date() : undefined,
      },
    })
    return
  }

  const elapsed = Date.now() - record.lastActiveAt.getTime()
  const joinWindowRemaining = record.pairTopic && !record.pairStartedAt
    ? pairJoinWindow - (Date.now() - record.createdAt.getTime())
    : 0
  const delay = Math.max(0, record.system.deleteDelay * 1000 - elapsed, joinWindowRemaining)
  const remove = async () =>
    serialize(`room:${channel.id}`, async () => {
      timers.delete(channel.id)
      const current = await channel.guild.channels.fetch(channel.id).catch((error) => {
        if (error.code === 10003) return null
        throw error
      })
      if (current instanceof VoiceChannel && current.members.size) return
      if (current) await current.delete("Sala temporária vazia")
      await prisma.tempVoiceChannel.deleteMany({
        where: { channelId: channel.id },
      })
      joined.delete(channel.id)
    })
  // Always defer, so callers already holding the room lock can finish.
  const timer = setTimeout(
    () => void remove().catch((error) => console.error("[TempVoice] Exclusão falhou", error)),
    delay,
  )
  timer.unref()
  timers.set(channel.id, timer)
}

export async function reconcile(client: Client) {
  const records = await prisma.tempVoiceChannel.findMany({
    include: { system: true },
  })

  for (const record of records) {
    const guild = client.guilds.cache.get(record.system.guildId)
    if (!guild) continue

    try {
      const channel = await guild.channels.fetch(record.channelId)

      if (!(channel instanceof VoiceChannel)) {
        await prisma.tempVoiceChannel.deleteMany({
          where: { channelId: record.channelId },
        })
        continue
      }

      await serialize(`room:${channel.id}`, async () => {
        await syncRoomPanel(channel, channel.members.size > 0).catch((error) =>
          console.error("[TempVoice] Falha ao atualizar painel público", channel.id, error),
        )
        await applyAccess(channel)
        await settleChannel(channel)
      })
    } catch (error) {
      if ((error as { code?: number }).code === 10003)
        await prisma.tempVoiceChannel.deleteMany({
          where: { channelId: record.channelId },
        })
      else console.error("[TempVoice] Reconciliação falhou", record.channelId, error)
    }
  }
}
