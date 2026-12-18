import { saoPaulo } from "@lib/saoPauloCalendar.js"

export function votingResult(optionIds: string[], votes: { optionId: string }[]) {
  const counts = new Map(optionIds.map((id) => [id, 0]))
  for (const vote of votes)
    if (counts.has(vote.optionId)) counts.set(vote.optionId, counts.get(vote.optionId)! + 1)
  const maximum = Math.max(0, ...counts.values())
  const leaders = maximum ? optionIds.filter((id) => counts.get(id) === maximum) : []
  return {
    counts,
    leaders,
    status: maximum === 0 ? "NO_VOTES" : leaders.length === 1 ? "CLOSED" : "TIE",
    winnerId: leaders.length === 1 ? leaders[0] : null,
  }
}

export function parseCinemaSession(value: string) {
  const brazilian = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})$/.exec(value)
  if (brazilian) value = `${brazilian[3]}-${brazilian[2]}-${brazilian[1]} ${brazilian[4]}`
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value))
    throw new Error("Informe a sessão no formato DD/MM/AAAA HH:mm, no horário de São Paulo.")
  const parsed = new Date(value.replace(" ", "T") + ":00-03:00")
  if (!Number.isFinite(parsed.getTime())) throw new Error("Data da sessão inválida.")
  const p = new Intl.DateTimeFormat("sv-SE", {
    timeZone: saoPaulo,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(parsed)
  if (p !== value) throw new Error("Data da sessão inválida.")
  return parsed
}
