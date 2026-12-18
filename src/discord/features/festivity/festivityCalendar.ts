import { saoPaulo } from "@lib/saoPauloCalendar.js"

export const festivityTimezone = saoPaulo

// O índice reserva 32 dias por mês para representar períodos anuais inclusive em anos bissextos.
export function parseAnnualDate(value: string) {
  if (!/^\d{2}\/\d{2}$/.test(value)) throw new Error("Use a data no formato DD/MM, por exemplo 25/12.")
  const [day, month] = value.split("/").map(Number)
  const date = new Date(Date.UTC(2024, month - 1, day))
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Error("Data inválida.")
  return month * 32 + day
}

export function formatAnnualDate(value: number) {
  return `${String(value % 32).padStart(2, "0")}/${String(Math.floor(value / 32)).padStart(2, "0")}`
}

export function annualDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: festivityTimezone,
    day: "numeric",
    month: "numeric",
  }).formatToParts(now)
  return (
    Number(parts.find((x) => x.type === "month")!.value) * 32 +
    Number(parts.find((x) => x.type === "day")!.value)
  )
}

export function includesDay(start: number, end: number, day: number) {
  return start <= end ? day >= start && day <= end : day >= start || day <= end
}

export function overlaps(a: { startDay: number; endDay: number }, b: { startDay: number; endDay: number }) {
  return (
    includesDay(a.startDay, a.endDay, b.startDay) ||
    includesDay(a.startDay, a.endDay, b.endDay) ||
    includesDay(b.startDay, b.endDay, a.startDay)
  )
}
