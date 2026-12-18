export const saoPaulo = "America/Sao_Paulo"

const calendar = new Intl.DateTimeFormat("en", {
  timeZone: saoPaulo, year: "numeric", month: "2-digit", day: "2-digit",
})
const offset = new Intl.DateTimeFormat("en", { timeZone: saoPaulo, timeZoneName: "longOffset" })

export function formatBrazilianDate(isoDate: string) {
  const [year, month, day] = isoDate.split("-")
  return `${day}/${month}/${year}`
}

export function localDay(now: Date) {
  const parts = calendar.formatToParts(now)
  const part = (type: string) => Number(parts.find((value) => value.type === type)?.value)
  return new Date(Date.UTC(part("year"), part("month") - 1, part("day")))
}

export function localMidnight(day: Date) {
  const midday = new Date(day.getTime() + 12 * 3_600_000)
  const zone = offset.formatToParts(midday).find(({ type }) => type === "timeZoneName")?.value.slice(3)
  return new Date(`${day.toISOString().slice(0, 10)}T00:00:00${zone || "Z"}`)
}

export function weekWindow(now: Date) {
  const monday = localDay(now)
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7)
  const nextMonday = new Date(monday)
  nextMonday.setUTCDate(nextMonday.getUTCDate() + 7)
  return { period: monday.toISOString().slice(0, 10), closesAt: localMidnight(nextMonday), monday }
}
