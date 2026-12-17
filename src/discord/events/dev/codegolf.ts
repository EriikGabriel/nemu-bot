import { CodegolfError, getActiveRound, getDevStage, submitDevAnswer } from "@features/dev/codegolf.js"
import { challengeCard, challengeHelp, challengeReceipt, stageCard } from "@features/dev/devChallengeUi.js"
import { answerLimit, stageLabels } from "@features/dev/devChallenges.js"
import {
  ActionRowBuilder,
  type Interaction,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js"
import { createEvent } from "#base"
import { prisma } from "#database"

const ephemeral = MessageFlags.Ephemeral

function answerModal(roundId: string, stage: number) {
  const answer = new TextInputBuilder()
    .setCustomId("answer")
    .setLabel("Resposta em JSON")
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(answerLimit)
    .setRequired(true)

  return new ModalBuilder()
    .setCustomId(`codegolf/answer/${roundId}/${stage}`)
    .setTitle(`Responder · ${stageLabels[stage]}`)
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(answer))
}

export async function handleCodegolfInteraction(interaction: Interaction) {
  if (!(interaction.isButton() || interaction.isModalSubmit()) || !interaction.guildId) return
  const [group, action, roundId, option, letter] = interaction.customId.split("/")
  if (group !== "codegolf") return
  if (interaction.isButton() && action === "help") {
    await interaction.reply({ ...challengeHelp(), flags: [ephemeral, MessageFlags.IsComponentsV2] })
    return
  }
  if (!roundId) return
  if (interaction.isButton() ? !["overview", "stage", "respond", "pick"].includes(action) : action !== "answer") return

  const guildId = interaction.guildId
  const userId = interaction.user.id
  let updating = false
  try {
    if (interaction.isButton() && action === "overview") {
      await interaction.deferUpdate()
      updating = true
      const { round, quiz } = await getActiveRound(guildId, roundId)
      await interaction.editReply({ ...challengeCard(round, quiz, round.game?.winnerRoleId), content: null, embeds: [] })
      return
    }

    const stage = Number(option)
    if (!option || !Number.isInteger(stage) || stage < 0 || stage >= stageLabels.length)
      throw new CodegolfError("Escolha uma etapa no painel do desafio.")

    if (interaction.isModalSubmit()) {
      await interaction.deferReply({ flags: ephemeral })
      await submitDevAnswer(guildId, roundId, userId, stage, interaction.fields.getTextInputValue("answer"), "modal")
      await interaction.editReply(challengeReceipt(roundId))
      return
    }

    if (action === "pick") {
      await interaction.deferUpdate()
      updating = true
      await submitDevAnswer(guildId, roundId, userId, stage, letter ?? "", "choice")
      await interaction.editReply({ ...challengeReceipt(roundId, letter), content: null, embeds: [] })
      return
    }

    if (action === "stage") {
      if (interaction.message.flags.has(ephemeral)) {
        await interaction.deferUpdate()
        updating = true
      } else {
        await interaction.deferReply({ flags: ephemeral })
      }
    }
    const question = await getDevStage(guildId, roundId, stage)
    const answered = await prisma.devChallengeAnswer.findUnique({
      where: { roundId_userId_stage: { roundId, userId, stage } },
      select: { stage: true },
    })
    if (action === "respond") {
      if (answered) throw new CodegolfError("Você já enviou sua resposta final desta etapa.")
      if (question.answer.type === "choice") throw new CodegolfError("Escolha uma alternativa pelos botões da etapa.")
      await interaction.showModal(answerModal(roundId, stage))
      return
    }

    await interaction.editReply({ ...stageCard(roundId, stage, question, Boolean(answered)), content: null, embeds: [] })
  } catch (error) {
    if (!(error instanceof CodegolfError)) console.error("[Desafio Dev] Falha na interação", guildId, error)
    const content = error instanceof CodegolfError ? error.message : "Não foi possível concluir agora. Tente de novo em instantes."
    if (interaction.deferred && !updating) await interaction.editReply(content)
    else if (interaction.deferred || interaction.replied) await interaction.followUp({ content, flags: ephemeral })
    else await interaction.reply({ content, flags: ephemeral })
  }
}

export default createEvent({
  name: "codegolfControls",
  event: "interactionCreate",
  run: handleCodegolfInteraction,
})
