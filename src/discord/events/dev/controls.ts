import { helloWorldMessage } from "@features/dev/helloWorld.js"
import { MessageFlags, type Interaction } from "discord.js"
import { createEvent } from "#base"

export async function handleDevInteraction(interaction: Interaction) {
  if (!interaction.isStringSelectMenu()) return

  const [group, action, owner] = interaction.customId.split("/")
  if (group !== "dev" || action !== "hello-world") return
  if (owner !== interaction.user.id) {
    await interaction.reply({
      content: "Abra seu próprio comando em /dev para usar este controle.",
      flags: MessageFlags.Ephemeral,
    })
    return
  }

  await interaction.update({ ...helloWorldMessage(owner, interaction.values[0] ?? null), content: null })
}

export default createEvent({
  name: "devControls",
  event: "interactionCreate",
  run: handleDevInteraction,
})
