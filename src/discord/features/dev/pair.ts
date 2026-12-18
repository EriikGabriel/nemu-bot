import { accessOverwrites } from "@features/tempvoice/roomAccess.js"
import { cancelDeletion, settleChannel } from "@features/tempvoice/roomLifecycle.js"
import { serialize } from "@features/tempvoice/roomLock.js"
import { publishRoomPanel } from "@features/tempvoice/roomPanelPublication.js"
import {
  CategoryChannel,
  ChannelType,
  type GuildMember,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  VoiceChannel,
} from "discord.js"
import { prisma } from "#database"

export class PairRoomError extends Error {}

interface PairOptions {
  topic: string
  technology: string | null
  goal: string | null
  url: string | null
  systemName: string | null
}

export async function openPairRoom(member: GuildMember, options: PairOptions, sourceChannelId: string) {
  function checkVoiceChannel() {
    if (member.voice.channelId !== sourceChannelId)
      throw new PairRoomError("Seu canal de voz mudou. Use /dev pair de novo na call atual.")
  }

  const topic = options.topic.replace(/\s+/gu, " ").trim()
  if (!topic) throw new PairRoomError("Informe um tema para a sessão.")

  const contextUrl = options.url?.trim()
  const url = contextUrl ? URL.parse(contextUrl) : null
  if (contextUrl && (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password))
    throw new PairRoomError("Informe um link de contexto começando com https:// ou http://.")

  const guild = member.guild
  const name = options.systemName?.trim()
  const systems = await prisma.tempVoiceSystem.findMany({
    where: { guildId: guild.id, enabled: true, ...(name && { name }) },
    orderBy: { name: "asc" },
  })
  const available = []
  for (const system of systems) {
    const category = await guild.channels.fetch(system.categoryId).catch((error) => {
      if (error.code === RESTJSONErrorCodes.UnknownChannel) return null
      throw error
    })
    if (
      category instanceof CategoryChannel &&
      category.permissionsFor(member)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect])
    ) {
      available.push(system)
    }
  }

  const [system] = available
  if (!system) {
    throw new PairRoomError(
      name
        ? "Esse sistema de salas está indisponível. Confira o nome e seu acesso à categoria."
        : "Você precisa de acesso a um sistema de salas temporárias ativo neste servidor.",
    )
  }
  if (available.length > 1) {
    throw new PairRoomError(
      `Use a opção \`sistema\` para escolher onde criar a sala. Sistemas disponíveis: ${available.map(({ name }) => name).join(", ").slice(0, 500)}.`,
    )
  }

  const result = await serialize(`create:pair:${guild.id}:${member.id}`, async () => {
    checkVoiceChannel()
    const existing = await prisma.tempVoiceChannel.findFirst({
      where: { systemId: system.id, ownerId: member.id, pairTopic: { not: null } },
    })
    if (existing) {
      const channel = await guild.channels.fetch(existing.channelId).catch((error) => {
        if (error.code === RESTJSONErrorCodes.UnknownChannel) return null
        throw error
      })
      if (channel instanceof VoiceChannel) {
        await serialize(`room:${channel.id}`, async () => {
          checkVoiceChannel()
          if (channel.id !== sourceChannelId) await member.voice.setChannel(channel)
          cancelDeletion(channel.id)
        })
        return { channel, reused: true }
      }
      await prisma.tempVoiceChannel.deleteMany({ where: { channelId: existing.channelId } })
    }

    checkVoiceChannel()
    const channel = await guild.channels.create({
      name: `💻 Pair · ${topic}`,
      type: ChannelType.GuildVoice,
      parent: system.categoryId,
      bitrate: Math.min(64000, guild.maximumBitrate),
      permissionOverwrites: accessOverwrites(guild, member.id, "HIDDEN", []),
    })
    try {
      await serialize(`room:${channel.id}`, async () => {
        await prisma.tempVoiceChannel.create({
          data: {
            channelId: channel.id,
            systemId: system.id,
            ownerId: member.id,
            templateType: "QUARTINHOS",
            privacy: "HIDDEN",
            pairTopic: topic,
            pairTechnology: options.technology?.trim() || null,
            pairGoal: options.goal?.trim() || null,
            pairUrl: url?.href ?? null,
          },
        })
        await settleChannel(channel)
        checkVoiceChannel()
        await member.voice.setChannel(channel)
      })
    } catch (error) {
      cancelDeletion(channel.id)
      await channel.delete("Criação incompleta da sala de pair programming")
      await prisma.tempVoiceChannel.deleteMany({ where: { channelId: channel.id } })
      throw error
    }

    return { channel, reused: false }
  })

  try {
    await publishRoomPanel(result.channel)
    return { ...result, panelReady: true }
  } catch (error) {
    console.error("[Dev] Falha ao publicar o painel de pair programming", result.channel.id, error)
    return { ...result, panelReady: false }
  }
}
