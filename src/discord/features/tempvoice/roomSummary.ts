import { EmbedBuilder, escapeMarkdown, type VoiceChannel } from "discord.js"
import { privacyLabels, type Privacy } from "./roomRules.js"

interface RoomPanelRecord {
  ownerId: string
  privacy: string
  access: { userId: string; kind: string }[]
}

function accessList(access: RoomPanelRecord["access"], kind: string) {
  return (
    access
      .filter((entry) => entry.kind === kind)
      .map((entry) => `<@${entry.userId}>`)
      .join(", ") || "Nenhum"
  )
}

export function createRoomPanel(
  channel: Pick<VoiceChannel, "name" | "userLimit" | "bitrate">,
  record: RoomPanelRecord,
  viewerId: string,
  notice?: string,
) {
  const summary = new EmbedBuilder().setTitle(`🎙️ ${escapeMarkdown(channel.name)}`)

  if (viewerId === record.ownerId) {
    summary.setDescription(
      [
        `Dono: <@${record.ownerId}>`,
        `Privacidade: ${privacyLabels[record.privacy as Privacy]} · Limite: ${channel.userLimit || "sem limite"}`,
        `Bitrate: ${channel.bitrate / 1000} kb/s`,
        `Convidados: ${accessList(record.access, "ALLOW")}`,
        `Bloqueados: ${accessList(record.access, "BLOCK")}`,
      ].join("\n"),
    )
  }

  return {
    content: notice,
    embeds: [summary],
    components: [],
    allowedMentions: { parse: [] },
  }
}
