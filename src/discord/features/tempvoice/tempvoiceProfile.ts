import type { VoiceChannel } from "discord.js"
import { prisma } from "#database"
import { accessOverwrites, type authorize } from "./tempvoice.js"

type Room = Awaited<ReturnType<typeof authorize>>

export async function saveRoomProfile(room: Room) {
  const channel = await room.channel.fetch()
  const { record } = room
  const guildId = channel.guild.id
  const userId = record.ownerId
  const settings = {
    name: channel.name,
    userLimit: channel.userLimit,
    bitrate: channel.bitrate,
    privacy: record.privacy,
  }
  await prisma.tempVoiceProfile.upsert({
    where: { guildId_userId: { guildId, userId } },
    create: { guildId, userId, ...settings },
    update: settings,
  })
  return channel
}

export async function applyRoomProfile({ channel, record }: Room): Promise<Room> {
  const profile = await prisma.tempVoiceProfile.findUnique({
    where: { guildId_userId: { guildId: channel.guild.id, userId: record.ownerId } },
  })
  if (!profile) throw new Error("Use Salvar perfil no menu Configurações do chat da sala antes de aplicá-lo.")

  const settings = {
    name: profile.name,
    userLimit: profile.userLimit,
    bitrate: Math.min(profile.bitrate, channel.guild.maximumBitrate),
  }
  if (profile.privacy === record.privacy) {
    return { channel: await channel.edit(settings), record }
  }

  const permissionOverwrites = accessOverwrites(channel.guild, record.ownerId, profile.privacy, record.access)
  const previousPrivacy = record.privacy
  const where = { channelId: channel.id }
  await prisma.tempVoiceChannel.update({ where, data: { privacy: profile.privacy } })
  let updatedChannel: VoiceChannel

  try {
    updatedChannel = await channel.edit({ ...settings, permissionOverwrites })
  } catch (error) {
    await prisma.tempVoiceChannel
      .updateMany({
        where: { ...where, ownerId: record.ownerId, privacy: profile.privacy },
        data: { privacy: previousPrivacy },
      })
      .catch((cause) => console.error("[TempVoice] Falha ao restaurar privacidade", channel.id, cause))
    throw error
  }

  return { channel: updatedChannel, record: { ...record, privacy: profile.privacy } }
}
