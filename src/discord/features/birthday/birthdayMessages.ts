import { escapeMarkdown } from "discord.js"

export const defaultBirthdayMessage = "🎉 Feliz aniversário {user}! Parabéns pelo seu dia! 🎂"
export const defaultBotBirthdayMessage =
  "🎂 Hoje é meu aniversário! Obrigada por fazerem parte da minha história no {server}. Já coloquei meu chapéu de festa! 🥳"
export const birthdayMessageVariables =
  "Use `{user}` para mencionar, `{name}` para o nome do membro, `{server}` para o servidor e `{date}` para a data (DD/MM)."

type BirthdayVariables = { user: string; name: string; server: string; date: string }

const placeholders = /\{([a-z][a-z_0-9]*)\}/gi
const maxMessageLength = 1900

function render(template: string, values: BirthdayVariables) {
  return template.replace(placeholders, (placeholder, key: string) =>
    Object.hasOwn(values, key) ? values[key as keyof BirthdayVariables] : placeholder,
  )
}

export function validateBirthdayMessage(template: string) {
  const maxValues = {
    user: "<@" + "0".repeat(20) + ">",
    name: "x".repeat(200),
    server: "x".repeat(200),
    date: "00/00",
  }
  for (const [, key] of template.matchAll(placeholders)) {
    if (!Object.hasOwn(maxValues, key)) throw new Error(`Variável desconhecida: {${key}}.`)
  }
  if (!template.trim() || render(template, maxValues).length > maxMessageLength) {
    throw new Error("Escreva uma mensagem de até 1900 caracteres após preencher as variáveis.")
  }
  return template.trim()
}

export function renderBirthdayMessage(
  template: string,
  member: { id: string; displayName: string },
  serverName: string,
  day: number,
  month: number,
) {
  return render(template, {
    user: `<@${member.id}>`,
    name: escapeMarkdown(member.displayName),
    server: escapeMarkdown(serverName),
    date: `${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}`,
  })
}
