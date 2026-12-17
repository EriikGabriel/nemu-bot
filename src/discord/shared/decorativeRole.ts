import { PermissionFlagsBits, type GuildMember, type Role } from "discord.js"

export function isManageableRole(role: Role) {
  return role.id !== role.guild.id && !role.managed && role.editable
}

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

export function canUseDecorativeRole(role: Role) {
  return isManageableRole(role) && !grantsAccess(role)
}

export function validateDecorativeRole(role: Role, actor: GuildMember) {
  if (!isManageableRole(role))
    throw new Error("Escolha um cargo que o Nemu possa gerenciar e que esteja abaixo do cargo dele.")

  if (
    !actor.permissions.has(PermissionFlagsBits.ManageRoles) ||
    (actor.id !== role.guild.ownerId && actor.roles.highest.comparePositionTo(role) <= 0)
  ) {
    throw new Error("Você precisa de Gerenciar cargos e o cargo escolhido deve estar abaixo do seu.")
  }

  if (grantsAccess(role))
    throw new Error("Escolha um cargo decorativo, sem permissões próprias nem acesso extra a canais.")
}
