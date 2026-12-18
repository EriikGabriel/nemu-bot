import { type Client, VoiceChannel } from "discord.js"
import { prisma } from "#database"
import { applyAccess } from "./roomAccess.js"
import { serialize } from "./roomLock.js"
import { syncRoomPanel } from "./roomPanelPublication.js"

const pairJoinWindow = 120_000

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const joined = new Map<string, Map<string, number>>()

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
