import { createEvent } from "#base"
import { prisma } from "#database"
import { ActivityType, ChannelType, VoiceChannel } from "discord.js"
import { accessOverwrites, cancelDeletion, noteJoin, noteLeave, refreshPanel, serialize, settleChannel } from "../../services/tempvoice.js"

export default createEvent({
  name: "voiceStateUpdate",
  event: "voiceStateUpdate",
  async run(oldState, newState) {
    const member = newState.member
    if (!member || oldState.channelId === newState.channelId) return
    try {
      if (oldState.channel instanceof VoiceChannel) {
        const channel = oldState.channel
        noteLeave(channel.id, member.id)
        await serialize(`room:${channel.id}`, async () => {
          await prisma.tempVoiceChannel.updateMany({ where: { channelId: channel.id }, data: { lastActiveAt: new Date() } })
          await settleChannel(channel)
        })
      }
      if (!(newState.channel instanceof VoiceChannel)) return
      const joinedChannel = newState.channel
      noteJoin(joinedChannel.id, member.id)
      cancelDeletion(joinedChannel.id)
      await serialize(`room:${joinedChannel.id}`, () => settleChannel(joinedChannel))
      if (member.user.bot) return
      const entry = await prisma.tempVoiceJoinChannel.findUnique({ where: { channelId: joinedChannel.id }, include: { system: true } })
      if (!entry?.system.enabled) return
      await serialize(`create:${entry.systemId}:${member.id}`, async () => {
        if (member.voice.channelId !== joinedChannel.id) return
        const existing = await prisma.tempVoiceChannel.findFirst({ where: { systemId: entry.systemId, ownerId: member.id } })
        if (existing) {
          const voice = await member.guild.channels.fetch(existing.channelId).catch(error => {
            if (error.code === 10003) return null
            throw error
          })
          if (voice instanceof VoiceChannel) { await member.voice.setChannel(voice); return }
          await prisma.tempVoiceChannel.deleteMany({ where: { channelId: existing.channelId } })
        }
        const template = await prisma.tempVoiceTemplate.findUnique({ where: { systemId_type: { systemId: entry.systemId, type: entry.templateType } } })
        if (!template) throw new Error("Template de entrada não configurado")
        const game = member.presence?.activities.find(activity => activity.type === ActivityType.Playing)?.name || "Jogando"
        const name = template.nameTemplate.replaceAll("{user}", member.displayName).replaceAll("{game}", game).slice(0,100)
        const channel = await member.guild.channels.create({
          name, type: ChannelType.GuildVoice, parent: entry.system.categoryId,
          userLimit: template.userLimit ?? 0,
          bitrate: Math.min(template.bitrate ?? 64000, member.guild.maximumBitrate),
          permissionOverwrites: accessOverwrites(member.guild, member.id, template.privacy, []),
        })
        try {
          await prisma.tempVoiceChannel.create({ data: { channelId: channel.id, ownerId: member.id, systemId: entry.systemId, templateType: template.type, privacy: template.privacy } })
          if (member.voice.channelId !== joinedChannel.id) throw new Error("O usuário saiu da entrada durante a criação")
          await member.voice.setChannel(channel)
        } catch (error) {
          // Delete Discord first: keep the database record available for recovery if deletion fails.
          await channel.delete("Criação incompleta")
          await prisma.tempVoiceChannel.deleteMany({ where: { channelId: channel.id } })
          throw error
        }
        try { await refreshPanel(channel) } catch (error) { console.error("[TempVoice] Painel indisponível; use /room panel", error) }
      })
    } catch (error) { console.error("[TempVoice] Falha ao processar mudança de voz", error) }
  },
})
