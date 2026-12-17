const units = [
  { pattern: /^(?:dias?|d)$/i, seconds: 86400, singular: "dia", plural: "dias" },
  { pattern: /^(?:horas?|h)$/i, seconds: 3600, singular: "hora", plural: "horas" },
  { pattern: /^(?:minutos?|min|m)$/i, seconds: 60, singular: "minuto", plural: "minutos" },
  { pattern: /^(?:segundos?|seg|s)$/i, seconds: 1, singular: "segundo", plural: "segundos" },
]

export function parseDuration(value: string, bareUnit: number): number | null {
  let remaining = value.trim()
  if (/^\d+$/.test(remaining)) return Number(remaining) * bareUnit
  if (!remaining) return null
  let total = 0
  let previousUnit = Infinity
  while (remaining) {
    const part = /^(\d+)\s*([a-z]+)/i.exec(remaining)
    if (!part) return null
    const unit = units.find((unit) => unit.pattern.test(part[2]))
    if (!unit || unit.seconds >= previousUnit) return null
    total += Number(part[1]) * unit.seconds
    previousUnit = unit.seconds
    remaining = remaining.slice(part[0].length).trimStart()
  }
  return total
}

export function formatDuration(seconds: number): string {
  const parts = []

  for (const unit of units) {
    const count = Math.floor(seconds / unit.seconds)
    if (count) parts.push(`${count} ${count === 1 ? unit.singular : unit.plural}`)
    seconds %= unit.seconds
  }

  return parts.join(" e ") || "0 segundos"
}
