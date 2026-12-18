import { formatBrazilianDate } from "@lib/saoPauloCalendar.js"
import {
  ApplicationCommandOptionType as Option, type ChatInputCommandInteraction, LabelBuilder, ModalBuilder,
  type ModalSubmitInteraction, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle,
} from "discord.js"
import { SidequestError } from "./catalog.js"
import { genres, resolveMission, type Draft } from "./missions.js"
import { matchesMission } from "./tracking.js"

export const missionOptions = [
  { name: "date", description: "Data da missão ou dia da semana correspondente (DD/MM/AAAA)", type: Option.String, required: true, minLength: 10, maxLength: 10 },
  { name: "slot", description: "Vaga no quadro semanal", type: Option.Integer, required: true, minValue: 1, maxValue: 3 },
] as const

const missionTypes = [
  { label: "Tempo acumulado", value: "time" },
  { label: "Dois jogos diferentes", value: "games" },
  { label: "Duas sessões no mesmo jogo", value: "sessions" },
] as const

export const missionAdvancedOptions = [
  { name: "points", description: "Nemu Points por concluir a missão", type: Option.Integer, minValue: 1, maxValue: 100 },
  { name: "genre", description: "Gênero aceito", type: Option.Integer, choices: [
    ...genres.map(({ id, label }) => ({ name: label, value: id })), { name: "Qualquer gênero", value: 0 },
  ] },
  { name: "games", description: "Slugs do IGDB separados por vírgula (até 4). Use - para limpar", type: Option.String, maxLength: 200 },
  { name: "event", description: "Nome da data especial. Use - para limpar", type: Option.String, maxLength: 50 },
] as const

const missionTextFields = {
  title: { label: "Título", maxLength: 75, style: TextInputStyle.Short },
  objective: { label: "Objetivo", maxLength: 320, style: TextInputStyle.Paragraph },
  minutes: { label: "Minutos", maxLength: 3, style: TextInputStyle.Short },
  thanks: { label: "Agradecimento", maxLength: 200, style: TextInputStyle.Paragraph },
} as const

export function missionModal(customId: string, creating: boolean, date: string, slot: number) {
  function textField(id: keyof typeof missionTextFields) {
    const { label, maxLength, style } = missionTextFields[id]
    return new LabelBuilder().setLabel(label).setTextInputComponent(
      new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(maxLength)
        .setRequired(creating && id !== "thanks"),
    )
  }

  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle(`${creating ? "Criar" : "Editar"} missão · ${formatBrazilianDate(date)} · Vaga ${slot + 1}`)
    .addLabelComponents(
      textField("title").setDescription(creating ? "Nome que aparece no mural." : "Preencha só o que deseja alterar."),
      textField("objective").setDescription("Pedido da Nemu para os participantes."),
      new LabelBuilder().setLabel("Tipo de missão").setStringSelectMenuComponent(
        new StringSelectMenuBuilder().setCustomId("type").setRequired(creating).addOptions(...missionTypes),
      ),
      textField("minutes").setDescription("De 1 a 180, no total, por jogo ou por sessão."),
      textField("thanks").setDescription("Mensagem enviada ao concluir a missão."),
    )
}

export function readMissionEdit(options: ChatInputCommandInteraction["options"], fields: ModalSubmitInteraction["fields"], creating: boolean) {
  function readText(id: keyof typeof missionTextFields) {
    const raw = fields.fields.has(id) ? fields.getTextInputValue(id) : ""
    const value = raw?.trim()
    const { label, maxLength } = missionTextFields[id]
    if (!value && ((creating && id !== "thanks") || raw)) throw new SidequestError("Preencha o campo " + label + ".")
    if (raw?.length > maxLength) throw new SidequestError("O campo " + label + " aceita até " + maxLength + " caracteres.")
    return value || undefined
  }

  const title = readText("title")
  const request = readText("objective")
  const thanks = readText("thanks")
  const modeValue = fields.fields.has("type") ? fields.getStringSelectValues("type")?.[0] : undefined
  const mode = missionTypes.find(({ value }) => value === modeValue)?.value
  if (!mode && (creating || modeValue)) throw new SidequestError("Escolha um tipo de missão válido.")
  const minutesText = readText("minutes")
  const minutes = minutesText === undefined ? undefined : Number(minutesText)
  if (minutesText !== undefined && (!/^[0-9]+$/.test(minutesText) || !minutes || minutes > 180)) {
    throw new SidequestError("Informe um número inteiro de 1 a 180 no campo Minutos.")
  }

  const genreOption = options.getInteger("genre")
  const genre = genres.find(({ id }) => id === genreOption)
  const slugsInput = options.getString("games")?.trim()
  const slugs = slugsInput && slugsInput !== "-"
    ? [...new Set(slugsInput.toLowerCase().split(",").map((slug) => slug.trim()))]
    : undefined
  if (slugs && (slugs.length > 4 || slugs.some((slug) => !/^[a-z0-9-]+$/.test(slug)))) {
    throw new SidequestError("Informe até quatro slugs do IGDB separados por vírgula. Exemplo: celeste, gone-home.")
  }
  const event = options.getString("event")?.trim()
  const points = options.getInteger("points")
  if (event === "" || slugsInput === "") {
    throw new SidequestError("Preencha os campos de texto com conteúdo.")
  }

  const changed = Boolean(title || request || thanks || event || mode || minutes || points || genreOption !== null || slugsInput)
  return {
    changed,
    async validateGames(draft: Draft) {
      if (!draft.slugs?.length) return
      if (!slugsInput && genreOption === null && !mode) return
      try {
        const resolved = await resolveMission(draft)
        if ("games" in resolved && resolved.games) {
          const eligible = new Set(resolved.games.filter((game) => matchesMission(game, resolved)).map(({ id }) => id))
          if (eligible.size < (draft.mode === "games" ? 2 : 1)) {
            throw new SidequestError("Inclua jogos distintos suficientes que atendam aos critérios da missão.")
          }
        }
      } catch (error) {
        if (error instanceof SidequestError) throw error
        throw new SidequestError("Não consegui validar os jogos no IGDB. Confira os slugs e as credenciais da API.")
      }
    },
    apply(base: Draft, availableOn?: string): Draft {
      const result: Draft = {
        ...base,
        title: title ?? base.title,
        request: request ?? base.request,
        thanks: thanks ?? base.thanks,
        event: event === "-" ? undefined : event ?? base.event,
        mode: mode ?? base.mode,
        minutes: minutes ?? base.minutes,
        points: points ?? base.points,
        genreId: genreOption === null ? base.genreId : genre?.id,
        genreLabel: genreOption === null ? base.genreLabel : genre?.label,
        slugs: slugsInput ? slugs : base.slugs,
        availableOn: availableOn ?? base.availableOn,
        credits: slugsInput ? undefined : base.credits,
      }
      if (result.mode === "games" && result.slugs?.length === 1) {
        throw new SidequestError("O tipo Dois jogos diferentes precisa de dois ou mais jogos, ou de uma seleção aberta.")
      }
      return result
    },
  }
}
