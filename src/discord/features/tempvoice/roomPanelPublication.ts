import { RESTJSONErrorCodes, Routes, type VoiceChannel } from "discord.js"
import { prisma } from "#database"
import { createRoomChannelPanel } from "./roomChannelPanel.js"
import { serialize } from "./roomLock.js"

export async function syncRoomPanel(channel: VoiceChannel, publishIfMissing: boolean) {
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
