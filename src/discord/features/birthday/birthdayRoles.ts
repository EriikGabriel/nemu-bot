import { prisma } from "#database"
import { PermissionFlagsBits, RESTJSONErrorCodes, type Guild, type GuildMember, type Role } from "discord.js"
import { birthdayMembers } from "./birthdayMembers.js"

const syncs = new Map<string, Promise<void>>()

function grantsAccess(role: Role) {
  return (
    role.permissions.bitfield !== 0n ||
    role.guild.channels.cache.some(
      (channel) =>
        "permissionOverwrites" in channel &&
        (channel.permissionOverwrites.cache.get(role.id)?.allow.bitfield ?? 0n) !== 0n,
    )
  )
}

export function validateBirthdayRole(role: Role, actor: GuildMember) {
  if (role.id === role.guild.id || role.managed || !role.editable) {
    throw new Error("Escolha um cargo que o Nemu possa gerenciar e que esteja abaixo do cargo dele.")
  }

  if (
    !actor.permissions.has(PermissionFlagsBits.ManageRoles) ||
    (actor.id !== role.guild.ownerId && actor.roles.highest.comparePositionTo(role) <= 0)
  ) {
    throw new Error("Você precisa de Gerenciar cargos e o cargo escolhido deve estar abaixo do seu.")
  }

  if (grantsAccess(role))
    throw new Error("Escolha um cargo decorativo, sem permissões próprias nem acesso extra a canais.")
}

export function syncBirthdayRoles(guild: Guild, day: number, month: number) {
  const previous = syncs.get(guild.id) ?? Promise.resolve()
  const next = previous.catch(() => {}).then(() => updateBirthdayRoles(guild, day, month))
  syncs.set(guild.id, next)
  return next.finally(() => {
    if (syncs.get(guild.id) === next) syncs.delete(guild.id)
  })
}

async function updateBirthdayRoles(guild: Guild, day: number, month: number) {
  const guildId = guild.id
  const [settings, grants] = await Promise.all([
    prisma.guildConfig.findUnique({ where: { guildId }, select: { birthdayRoleId: true } }),
    prisma.birthdayRoleGrant.findMany({ where: { guildId } }),
  ])
  const role = settings?.birthdayRoleId ? await guild.roles.fetch(settings.birthdayRoleId) : null
  const members =
    role?.editable && !role.managed && role.id !== guildId && !grantsAccess(role)
      ? await birthdayMembers(guild, day, month)
      : []
  const eligible = new Set(members.filter((member) => !member.user.bot).map((member) => member.id))

  for (const grant of grants) {
    if (grant.roleId === role?.id && eligible.has(grant.userId)) continue

    try {
      await guild.members.fetch({ user: grant.userId, force: true }).then(async (member) => {
        if (member.roles.cache.has(grant.roleId))
          await member.roles.remove(grant.roleId, "Fim do cargo de aniversário")
      })
    } catch (error) {
      if (
        ![RESTJSONErrorCodes.UnknownMember, RESTJSONErrorCodes.UnknownRole].includes(
          (error as { code: number }).code,
        )
      ) {
        console.error("[Birthday] Falha ao retirar cargo", guildId, grant.userId, error)
        continue
      }
    }

    await prisma.birthdayRoleGrant.deleteMany({ where: grant })
  }

  if (!role) return

  for (const member of members) {
    if (!eligible.has(member.id) || member.roles.cache.has(role.id)) continue
    const grant = { guildId, userId: member.id, roleId: role.id }

    try {
      const fresh = await guild.members.fetch({ user: member.id, force: true })
      if (fresh.roles.cache.has(role.id)) continue
      // Registra antes do Discord para que uma execução interrompida possa ser retomada.
      await prisma.birthdayRoleGrant.upsert({
        where: { guildId_userId_roleId: grant },
        create: grant,
        update: {},
      })
      await fresh.roles.add(role, "Cargo temporário de aniversário")
    } catch (error) {
      console.error("[Birthday] Falha ao atribuir cargo", guildId, member.id, error)
    }
  }
}
