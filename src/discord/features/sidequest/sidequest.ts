import { createHash } from "node:crypto"
import { Prisma, type SidequestBoard, type SidequestSettings } from "@database/prisma/client.js"
import { createKeyedQueue } from "@lib/keyedQueue.js"
import { formatBrazilianDate, localMidnight, saoPaulo, weekWindow } from "@lib/saoPauloCalendar.js"
import { type Client, type Guild, RESTJSONErrorCodes } from "discord.js"
import cron from "node-cron"
import { prisma } from "#database"
import { createMissions, draftWeek, missionSchema, missionsSchema, resolveMission, type Draft } from "./missions.js"
import { missionDate, missionOverrides, missionRules, SidequestError } from "./catalog.js"
import { rankingWindow, syncSidequestAwards } from "./awards.js"
import { boardCard } from "./sidequestUI.js"
import { igdbConfigured } from "@lib/igdb.js"
import { emptyTally } from "./tracking.js"

const serialize = createKeyedQueue()

export { SidequestError, rankingWindow }

export function currentSidequest(guildId: string, now = new Date()) {
  return prisma.sidequestBoard.findUnique({
    where: { guildId_week: { guildId, week: weekWindow(now).period } },
  })
}

export async function requireBoard(guildId: string, boardId: string, now = new Date()) {
  const board = await prisma.sidequestBoard.findUnique({
    where: { id: boardId, guildId, closesAt: { gt: now } },
  })
  if (!board) throw new SidequestError("Essa semana já terminou. Abra /sidequest para ver as missões atuais.")
  return board
}

async function publishBoard(guild: Guild, board: SidequestBoard, channelId: string) {
  const channel = await guild.channels.fetch(channelId)
  if (!channel?.isSendable()) throw new SidequestError("Não consegui publicar as missões no canal configurado.")
  const payload = boardCard(board)
  if (board.messageId && board.messageChannel === channelId) {
    try {
      await channel.messages.edit(board.messageId, payload)
      return await prisma.sidequestBoard.update({
        where: { id: board.id }, data: { publishedRevision: board.revision },
      })
    } catch (error) {
      if ((error as { code?: number }).code !== RESTJSONErrorCodes.UnknownMessage) throw error
    }
  }
  const nonce = createHash("sha256").update(`${board.id}:${channelId}`).digest("hex").slice(0, 24)
  const message = await channel.send({ ...payload, nonce, enforceNonce: true })
  return prisma.sidequestBoard.update({
    where: { id: board.id },
    data: { messageId: message.id, messageChannel: channelId, publishedRevision: board.revision },
  })
}

export function syncSidequest(guild: Guild, targetChannelId?: string) {
  return serialize(guild.id, async () => {
    const settings = targetChannelId
      ? await prisma.sidequestSettings.upsert({
          where: { guildId: guild.id },
          create: { guildId: guild.id, channelId: targetChannelId },
          update: { channelId: targetChannelId },
        })
      : await prisma.sidequestSettings.findUnique({ where: { guildId: guild.id } })
    if (!settings) return null

    const now = new Date()
    const week = weekWindow(now)
    let board = await currentSidequest(guild.id, now)
    if (!board) {
      const overrides = await missionOverrides(guild.id, [week.period])
      const missions = await createMissions(week.monday, overrides.get(week.period))
      board = await prisma.sidequestBoard.upsert({
        where: { guildId_week: { guildId: guild.id, week: week.period } },
        create: { guildId: guild.id, week: week.period, closesAt: week.closesAt, missions },
        update: {},
      })
    }
    if (!board.messageId || board.messageChannel !== settings.channelId || board.publishedRevision !== board.revision) {
      board = await publishBoard(guild, board, settings.channelId)
    }
    return board
  })
}

export function acceptSidequest(guildId: string, boardId: string, userId: string, slot: number, revision = 0) {
  return serialize(guildId, async () => {
    const now = new Date()
    const board = await requireBoard(guildId, boardId, now)
    if ((board.revision ?? 0) !== revision) throw new SidequestError("O quadro foi atualizado. Abra /sidequest para ver as missões atuais.")
    const mission = missionsSchema.parse(board.missions)[slot]
    if (!mission) throw new SidequestError("Escolha uma das missões da semana.")
    if (mission.availableOn && !missionIsOpen(mission.availableOn, now)) {
      throw new SidequestError(`Essa missão abre em ${formatBrazilianDate(mission.availableOn)}, no horário de São Paulo.`)
    }
    await prisma.sidequestProgress.upsert({
      where: { boardId_userId_slot: { boardId, userId, slot } },
      create: { boardId, userId, slot, acceptedAt: now, tally: emptyTally },
      update: {},
    })
    return board
  })
}

export function missionIsOpen(availableOn: string | undefined, now = new Date()) {
  return !availableOn || localMidnight(new Date(`${availableOn}T00:00:00Z`)) <= now
}

export function manageSidequestMission(
  guild: Guild, date: string, slot: number,
  update: (current: Draft | null, original: Draft) => Draft | null | undefined | Promise<Draft | null | undefined>,
  moveTo?: string,
) {
  return serialize(guild.id, async () => {
    const { period, monday } = missionDate(date)
    const destination = moveTo ? missionDate(moveTo).period : period
    const original = draftWeek(monday)[slot]
    if (!original) throw new SidequestError("Escolha uma vaga de 1 a 3.")
    const catalog = await missionOverrides(guild.id, [...new Set([period, destination])])
    const overrides = catalog.get(period)
    const current = overrides?.has(slot) ? overrides.get(slot) ?? null : original
    const change = await update(current, original)
    const next = change === undefined ? original : change
    const moving = period !== destination
    const destinationOverrides = catalog.get(destination)
    if (moving && destinationOverrides?.get(slot)) {
      throw new SidequestError("Já existe uma missão personalizada nessa vaga da semana de destino.")
    }
    const edits = moving ? [{ week: period, mission: null }, { week: destination, mission: next }] : [{ week: period, mission: change }]
    const board = await currentSidequest(guild.id)
    const activeEdit = edits.find(({ week }) => week === board?.week)
    const active = activeEdit && board && board.closesAt > new Date() ? board : null
    const replacement = activeEdit?.mission === undefined ? original : activeEdit.mission
    const ruleChanged = moving || missionRules(current) !== missionRules(next)
    const resolved = active && replacement ? await resolveMission(replacement) : null

    const saved = await prisma.$transaction(async (transaction) => {
      for (const { week, mission: draft } of edits) {
        const key = { guildId: guild.id, week, slot }
        if (draft === undefined) {
          await transaction.sidequestMissionOverride.deleteMany({ where: key })
        } else {
          const mission = draft ? JSON.parse(JSON.stringify(draft)) as Prisma.InputJsonObject : Prisma.DbNull
          await transaction.sidequestMissionOverride.upsert({
            where: { guildId_week_slot: key }, create: { ...key, mission }, update: { mission },
          })
        }
      }
      if (!active) return null
      const missions = missionsSchema.parse(active.missions)
      missions[slot] = resolved ? missionSchema.parse(resolved) : null
      const saved = await transaction.sidequestBoard.update({
        where: { id: active.id }, data: { missions, revision: { increment: 1 } },
      })
      if (ruleChanged) {
        await transaction.sidequestProgress.deleteMany({
          where: { boardId: active.id, slot, completedAt: null },
        })
      }
      return saved
    })
    if (saved && active?.messageChannel) {
      await publishBoard(guild, saved, active.messageChannel)
        .catch((error) => console.error("[Sidequest] O quadro será atualizado no próximo ciclo", guild.id, error))
    }
    return { week: destination, reset: Boolean(active && ruleChanged) }
  })
}

export function configureSidequestAwards(guild: Guild, roles: Partial<Pick<SidequestSettings,
  "monthlyRoleId" | "annualFirstRoleId" | "annualSecondRoleId" | "annualThirdRoleId">>) {
  return serialize(guild.id, async () => {
    const current = await prisma.sidequestSettings.findUnique({ where: { guildId: guild.id } })
    if (!current) throw new SidequestError("Defina o canal com /sidequest-admin setup antes de configurar os cargos.")
    const updated = { ...current, ...roles }
    const ids = [updated.monthlyRoleId, updated.annualFirstRoleId, updated.annualSecondRoleId, updated.annualThirdRoleId].filter(Boolean)
    if (new Set(ids).size !== ids.length) throw new SidequestError("Escolha um cargo diferente para cada premiação.")
    const settings = await prisma.sidequestSettings.update({ where: { guildId: guild.id }, data: roles })
    return settings
  })
}

export function rankSidequests(entries: { userId: string; points: number; missions: number }[]) {
  let position = 0
  const sorted = entries.toSorted((a, b) => b.points - a.points || a.userId.localeCompare(b.userId))
  return sorted.map((entry, index) => {
    if (index === 0 || entry.points !== sorted[index - 1].points) position = index + 1
    return { ...entry, position }
  })
}

export async function sidequestRanking(guildId: string, period: "month" | "year", now = new Date()) {
  const { start, end } = rankingWindow(period, now)
  const rows = await prisma.sidequestProgress.groupBy({
    by: ["userId"],
    where: { board: { guildId }, completedAt: { gte: start, lt: end } },
    _sum: { points: true },
    _count: { slot: true },
  })
  return rankSidequests(rows.map(({ userId, _sum, _count }) => ({ userId, points: _sum.points ?? 0, missions: _count.slot })))
}

export function startSidequestJob(client: Client<true>) {
  const run = async () => {
    const games = await prisma.sidequestSettings.findMany()
    for (const settings of games) {
      const guild = client.guilds.cache.get(settings.guildId)
      if (!guild) continue
      await serialize(guild.id, async () => {
        const latest = await prisma.sidequestSettings.findUnique({ where: { guildId: guild.id } })
        if (latest) await syncSidequestAwards(guild, latest)
      }).catch((error) => console.error("[Sidequest] Falha ao fechar a premiação", guild.id, error))
      if (igdbConfigured()) await syncSidequest(guild).catch((error) => console.error("[Sidequest] Falha ao publicar", guild.id, error))
    }
    await prisma.sidequestProgress.deleteMany({
      where: { board: { closesAt: { lte: new Date() } }, completedAt: null },
    })
  }
  const tick = () => run().catch((error) => console.error("[Sidequest] Falha no agendamento", error))
  cron.schedule("*/15 * * * *", tick, { timezone: saoPaulo, noOverlap: true })
  void tick()
}
