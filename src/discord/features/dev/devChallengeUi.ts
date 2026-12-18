import { type CodegolfRound } from "@database/prisma/client.js"
import { button, buttons } from "@shared/buttons.js"
import { panelCard } from "@shared/panels.js"
import { ButtonStyle } from "discord.js"
import { choiceLetters, stageLabels, stagePoints, type DevChallenge, type DevStage } from "./devChallenges.js"

export type ChallengeRound = CodegolfRound
export const challengeColor = 0x5865f2
const stageStyles = [ButtonStyle.Success, ButtonStyle.Primary, ButtonStyle.Danger] as const

const help = () => button("codegolf/help", "Como jogar", ButtonStyle.Secondary, "❔")
const back = (roundId: string) => button(`codegolf/overview/${roundId}`, "Ver etapas")

export function challengeCard(round: ChallengeRound, quiz: DevChallenge, winnerRoleId?: string | null) {
  const due = Math.floor(round.closesAt.getTime() / 1000)
  const stages = quiz.stages.map((stage, index) =>
    `**${stageLabels[index]}** · ${stage.title} · ${stagePoints(stage)} Nemu Points`,
  ).join("\n")

  return panelCard(
    challengeColor,
    quiz.title,
    [
      "-# Desafio Dev semanal do Quartinho",
      `Envios até <t:${due}:f> (<t:${due}:R>).`,
      winnerRoleId ? `Cargo do campeão · <@&${winnerRoleId}>` : "",
      `\n${stages}`,
    ].filter(Boolean).join("\n"),
    [{
      row: buttons(
        ...stageLabels.map((label, index) => button(`codegolf/stage/${round.id}/${index}`, label, stageStyles[index])),
        help(),
      ),
    }],
  )
}

export function challengeHelp() {
  return panelCard(challengeColor, "Como jogar", [
    "**Escolha uma etapa.** Abertura, Investigação e Especialista valem até **5, 10 e 15 Nemu Points**. Jogue na ordem que quiser.",
    "**Responda em privado.** Use o botão da alternativa ou preencha os campos pedidos em JSON. Cada campo correto rende Nemu Points. Você tem um envio final por etapa.",
    "**Confira o placar.** O resultado e o crédito de Nemu Points saem no fechamento, à meia-noite de segunda-feira em São Paulo. Em caso de empate, contam a nota em Especialista, depois a de Investigação e, por fim, quem atingiu a pontuação primeiro. Se o servidor tiver um cargo de campeão, o vencedor recebe o cargo até o fim da próxima rodada.",
  ].join("\n\n"))
}

export function stageCard(roundId: string, index: number, stage: DevStage, answered: boolean) {
  const { answer } = stage
  const body = [
    `-# ${stageLabels[index]} · ${stagePoints(stage)} Nemu Points · ${answered ? "Resposta registrada" : "Um envio final"}`,
    stage.prompt,
  ]
  const navigation = { row: buttons(back(roundId), help()) }
  if (answer.type === "choice") {
    body.push(answer.options.map((value, i) => `**${choiceLetters[i]}.** ${value}`).join("\n"))
    return panelCard(challengeColor, stage.title, body.join("\n\n"), [
      ...(!answered ? [{
        heading: "Escolha uma alternativa para registrar sua resposta",
        row: buttons(...choiceLetters.map((letter) => button(`codegolf/pick/${roundId}/${index}/${letter}`, letter, ButtonStyle.Primary))),
      }] : []),
      navigation,
    ])
  }

  if (!answered) {
    body.push(
      "**Campos do objeto JSON**\n" +
      Object.entries(answer.checks).map(([key, item]) => `\`${key}\` · ${item.points} Nemu Points`).join("  •  "),
    )
  }
  return panelCard(challengeColor, stage.title, body.join("\n\n"), [
    {
      row: buttons(
        ...(!answered ? [button(`codegolf/respond/${roundId}/${index}`, "Responder em JSON", ButtonStyle.Primary)] : []),
        back(roundId),
        help(),
      ),
    },
  ])
}

export function challengeReceipt(roundId: string, choice?: string) {
  return panelCard(
    challengeColor,
    "Resposta registrada",
    [
      choice ? `Você escolheu a alternativa **${choice}**.` : undefined,
      "O placar, o gabarito e o crédito de Nemu Points saem no fechamento da rodada.",
    ].filter(Boolean).join("\n"),
    [{ row: buttons(back(roundId), help()) }],
  )
}
