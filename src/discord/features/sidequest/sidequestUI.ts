import { type SidequestBoard } from "@database/prisma/client.js"
import { formatBrazilianDate, saoPaulo } from "@lib/saoPauloCalendar.js"
import { button, buttons } from "@shared/buttons.js"
import { panelCard } from "@shared/panels.js"
import { ButtonStyle, escapeMarkdown, time, TimestampStyles } from "discord.js"
import { type sidequestCalendar } from "./catalog.js"
import { femaleProtagonistCategory } from "./igdb.js"
import { missionsSchema, type Draft, type Mission } from "./missions.js"
import { tallySchema } from "./tracking.js"

const color = 0x8c76e8
const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: saoPaulo, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
})
const protagonistLabel = "Protagonista mulher"
const protagonistCatalog = `[Ver jogos com protagonista mulher no IGDB](<${femaleProtagonistCategory}>)`

type Progress = { slot: number; completedAt: Date | null; tally: unknown; points?: number }
type Rank = { position: number; userId: string; points: number; missions: number }

function objective(mission: Mission) {
  const { mode, minutes, genreLabel, games, requiresFemaleProtagonist } = mission
  const titles = games?.map(({ title, url }) => {
    const label = escapeMarkdown(title.length > 75 ? `${title.slice(0, 72)}…` : title)
    return games.length <= 2 ? `[${label}](<${url}>)` : `**${label}**`
  }).join(" ou ")
  const eligible = [
    titles,
    genreLabel && `Gênero **${escapeMarkdown(genreLabel)}**`,
    requiresFemaleProtagonist && `**${protagonistLabel}**`,
  ].filter(Boolean).join(" · ")
  const goal = mode === "games"
    ? `**${minutes} min** em cada um de **2 jogos diferentes**.`
    : mode === "sessions"
      ? `**2 sessões de ${minutes} min** no mesmo jogo, com pelo menos 15 min de pausa visível.`
      : `**${minutes} min** de jogo no total.`
  return [
    `**Meta** · ${goal}`,
    `**O que conta** · ${eligible || "Qualquer jogo reconhecido pelo IGDB"}`,
    requiresFemaleProtagonist && `-# ${protagonistCatalog}`,
  ].filter(Boolean).join("\n")
}

function progressText(mission: Mission, progress?: Progress) {
  if (!progress) return ""
  if (progress.completedAt) return `✅ **Concluída** · +${progress.points ?? mission.points} Nemu Points\n> ${escapeMarkdown(mission.thanks)}`
  const tally = tallySchema.parse(progress.tally)
  const minutes = (ms: number) => Math.floor(ms / 60_000)
  if (mission.mode === "time") return `**Seu progresso** · ${minutes(tally.time)}/${mission.minutes} min`
  if (mission.mode === "sessions") {
    const current = tally.sessionCounted ? " · Aguardando nova sessão" : ` · ${minutes(tally.sessionTime)}/${mission.minutes} min na sessão atual`
    return `**Seu progresso** · ${tally.sessions}/2 sessões${current}`
  }
  const games = Object.values(tally.games).sort((a, b) => b - a)
  return `**Seu progresso** · ${minutes(games[0] ?? 0)}/${mission.minutes} min no primeiro jogo · ${minutes(games[1] ?? 0)}/${mission.minutes} min no segundo`
}

export function boardCard(board: SidequestBoard, progress?: Progress[]) {
  const missions = missionsSchema.parse(board.missions)
  const expiry = time(board.closesAt, TimestampStyles.RelativeTime)
  const entries = missions.flatMap((mission, slot) => {
    if (!mission) return []
    const state = progress?.find((row) => row.slot === slot)
    return [
      `### ${slot + 1}. ${escapeMarkdown(mission.title)}`,
      `**+${mission.points} Nemu Points**${mission.event ? ` · ${escapeMarkdown(mission.event)}` : ""}`,
      mission.availableOn && `**A partir de** ${formatBrazilianDate(mission.availableOn)} (São Paulo)`,
      `> ${escapeMarkdown(mission.request)}`,
      objective(mission),
      progressText(mission, state),
    ].filter(Boolean).join("\n")
  })
  const accept = missions.flatMap((mission, slot) => {
    if (!mission) return []
    const state = progress?.find((row) => row.slot === slot)
    return button(`sidequest/accept/${board.id}/${slot}/${board.revision ?? 0}`, state ? (state.completedAt ? `${slot + 1} · Concluída` : `${slot + 1} · Aceita`) : `Aceitar missão ${slot + 1}`, state ? ButtonStyle.Secondary : ButtonStyle.Primary)
      .setDisabled(Boolean(state))
  })
  return panelCard(color, progress ? "Meu progresso nas sidequests" : "Pedidos da Nemu", [
    `**Encerra** ${expiry} · ${dateFormat.format(board.closesAt)} (São Paulo)`,
    entries.length ? "Aceite uma missão e mantenha o jogo visível na sua atividade do Discord para contar o tempo." : "O mural está sem pedidos nesta semana.",
    ...entries,
    entries.length && "-# O tempo pausa se a atividade ficar oculta ou o jogo não for identificado. Ao concluir, você recebe Nemu Points no saldo e nos placares do servidor.",
  ].filter(Boolean).join("\n\n"), [
    ...(accept.length ? [{ row: buttons(...accept) }] : []),
    { row: buttons(
      button("sidequest/current", progress ? "Atualizar progresso" : "Meu progresso"),
      button("sidequest/rank/month", "Placar mensal"),
      button("sidequest/rank/year", "Placar anual"),
    ) },
  ])
}

export function rankingCard(period: "month" | "year", rows: Rank[], now = new Date()) {
  const label = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    ...(period === "month" ? { month: "long" } : {}),
  }).format(now)
  const lines = rows.slice(0, 15).map(({ position, userId, points, missions }) =>
    `**${position}º** <@${userId}> · **${points} Nemu Points** · ${missions} ${missions === 1 ? "missão" : "missões"}`,
  )
  if (rows.length > 15) lines.push(`-# Exibindo 15 de ${rows.length} participantes.`)
  return panelCard(color, `Placar ${period === "month" ? "mensal" : "anual"} de sidequests`, [
    `**${label}** · Nemu Points ganhos em sidequests`,
    lines.length ? lines.join("\n") : "Ainda ninguém pontuou neste período.",
    "-# Para os cargos, empates em pontos são decididos por missões concluídas e depois por quem atingiu a pontuação final primeiro.",
  ].join("\n\n"))
}

export function inspectCard(board: SidequestBoard, channelId: string, counts: { slot: number; accepted: number; completed: number }[]) {
  return panelCard(color, "Sidequests · Semana ativa", [
    `**Publicação** <#${channelId}> · **Semana** ${formatBrazilianDate(board.week)}\n**Encerra** ${dateFormat.format(board.closesAt)} (São Paulo)`,
    ...missionsSchema.parse(board.missions).map((mission, slot) => {
      if (!mission) return `### ${slot + 1}. Vaga sem missão`
      const count = counts.find((row) => row.slot === slot)
      return [
        `### ${slot + 1}. ${escapeMarkdown(mission.title)} · ${mission.points} Nemu Points`,
        mission.event && escapeMarkdown(mission.event),
        objective(mission),
        mission.games?.map(({ id, title }) => `${escapeMarkdown(title)} · ID IGDB \`${id}\``).join(" · "),
        mission.genreId && `Gênero IGDB \`${mission.genreId}\``,
        mission.credits?.map((url, index) => `[Créditos ${index + 1}](<${url}>)`).join(" · "),
        `${count?.accepted ?? 0} aceitas · ${count?.completed ?? 0} concluídas`,
      ].filter(Boolean).join("\n")
    }),
  ].join("\n\n"))
}

const modeLabel = { time: "Tempo acumulado", games: "Dois jogos diferentes", sessions: "Duas sessões no mesmo jogo" }

export function calendarCard(calendar: Awaited<ReturnType<typeof sidequestCalendar>>) {
  const { year, range, page, pages, weeks } = calendar
  return panelCard(color, `Calendário de sidequests · ${year ?? "54 semanas"}`, [
    `Página **${page} de ${pages}** · Para abrir detalhes, use \`/sidequest-admin mission\` com a data e a vaga.`,
    ...weeks.map(({ week, missions }) => [
      `### Semana de ${formatBrazilianDate(week)}`,
      ...missions.map(({ original, mission, changed }, slot) => {
        if (!mission) return `${slot + 1}. **Vaga removida** · Padrão: ${escapeMarkdown(original.title)}`
        const tags = [mission.event && escapeMarkdown(mission.event), changed && "Personalizada"].filter(Boolean)
        const eligible = mission.slugs
          ? (mission.slugs.length === 1 ? mission.slugs[0].slice(0, 45) : `${mission.slugs.length} jogos elegíveis`)
          : mission.requiresFemaleProtagonist ? protagonistLabel : mission.genreLabel
        return `${slot + 1}. **${escapeMarkdown(mission.title)}** · ${modeLabel[mission.mode]} · ${mission.points} Nemu Points${eligible ? ` · ${escapeMarkdown(eligible)}` : ""}${tags.length ? ` · ${tags.join(" · ")}` : ""}`
      }),
    ].join("\n")),
  ].join("\n\n"), [
    { row: buttons(
      button(`sidequest/calendar/${range}/${page - 1}`, "Anterior").setDisabled(page <= 1),
      button(`sidequest/calendar/${range}/${page + 1}`, "Próxima").setDisabled(page >= pages),
    ) },
  ])
}

export function missionDetailsCard(week: string, slot: number, original: Draft, override?: Draft | null) {
  function details(mission: Draft) {
    return [
      `**${escapeMarkdown(mission.title)}**`,
      `> ${escapeMarkdown(mission.request.replace("{jogo}", () => mission.slugs?.join(" ou ") ?? "o jogo escolhido"))}`,
      `**Validação** · ${modeLabel[mission.mode]} · ${mission.minutes} min · ${mission.points} Nemu Points`,
      `**Início** · ${formatBrazilianDate(mission.availableOn ?? week)} (São Paulo)`,
      mission.requiresFemaleProtagonist && `**O que conta** · ${protagonistLabel} · ${protagonistCatalog}`,
      mission.genreLabel && `**Gênero** · ${escapeMarkdown(mission.genreLabel)} (IGDB ${mission.genreId})`,
      mission.slugs && `**Jogos IGDB** · ${mission.slugs.map((slug) => `[${escapeMarkdown(slug)}](<https://www.igdb.com/games/${slug}>)`).join(" · ")}`,
      mission.event && `**Evento** · ${escapeMarkdown(mission.event)}`,
      `**Agradecimento** · ${escapeMarkdown(mission.thanks)}`,
    ].filter(Boolean).join("\n")
  }
  return panelCard(color, `Sidequests · ${formatBrazilianDate(week)} · Vaga ${slot + 1}`, [
    override === undefined ? "### Missão padrão" : "### Missão do calendário",
    override === null ? "Essa vaga foi removida." : details(override ?? original),
    override !== undefined && `### Padrão da rotação\n${details(original)}`,
  ].filter(Boolean).join("\n\n"))
}
