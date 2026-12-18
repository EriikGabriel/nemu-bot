export const privacyModes = ["OPEN", "CLOSED", "HIDDEN"] as const

export type Privacy = (typeof privacyModes)[number]

export const privacyLabels = {
  OPEN: "Aberta",
  CLOSED: "Fechada",
  HIDDEN: "Oculta",
}
export const minVoiceBitrate = 8000

export function isValidVoiceBitrate(value: number, maximum: number) {
  return Number.isInteger(value) && value >= minVoiceBitrate && value <= maximum
}
