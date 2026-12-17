import { type CodegolfGame } from "@database/prisma/client.js"
import { canUseDecorativeRole } from "@shared/decorativeRole.js"
import { type Guild, RESTJSONErrorCodes } from "discord.js"
import { prisma } from "#database"

function missingMemberOrRole(error: unknown) {
  const code = (error as { code?: number }).code
  return code === RESTJSONErrorCodes.UnknownMember || code === RESTJSONErrorCodes.UnknownRole
}

export async function reconcileChallengeRole(guild: Guild, game: CodegolfGame) {
  const { winnerRoleId, winnerUserId, awardedRoleId, awardedUserId } = game
  if (!awardedRoleId && (!winnerRoleId || !winnerUserId)) return

  const role = winnerRoleId && winnerUserId
    ? await guild.roles.fetch(winnerRoleId).catch((error) => {
        if (missingMemberOrRole(error)) return null
        throw error
      })
    : null
  const award = role && canUseDecorativeRole(role) ? role : null
  const sameAward = awardedRoleId === award?.id && awardedUserId === winnerUserId

  // Remove the previous grant before issuing a new one.
  if (awardedRoleId && awardedUserId && !sameAward) {
    try {
      const member = await guild.members.fetch({ user: awardedUserId, force: true })
      if (member.roles.cache.has(awardedRoleId))
        await member.roles.remove(awardedRoleId, "Fim do cargo do Desafio Dev semanal")
    } catch (error) {
      if (!missingMemberOrRole(error)) throw error
    }
    await prisma.codegolfGame.update({
      where: { guildId: guild.id },
      data: { awardedRoleId: null, awardedUserId: null },
    })
  }

  if (!award || !winnerUserId) return
  try {
    const member = await guild.members.fetch({ user: winnerUserId, force: true })
    if (member.roles.cache.has(award.id)) return
    // Record the grant first so that an interrupted Discord request can be retried.
    if (!sameAward) {
      await prisma.codegolfGame.update({
        where: { guildId: guild.id },
        data: { awardedRoleId: award.id, awardedUserId: winnerUserId },
      })
    }
    await member.roles.add(award.id, "Vencedor do Desafio Dev semanal")
  } catch (error) {
    if (!missingMemberOrRole(error)) throw error
  }
}
