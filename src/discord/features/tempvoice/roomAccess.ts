import { type Guild, type GuildMember, type OverwriteResolvable, OverwriteType, PermissionFlagsBits as P, VoiceChannel } from "discord.js"
import { prisma } from "#database"

export type AuthorizedRoom = Awaited<ReturnType<typeof authorize>>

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
