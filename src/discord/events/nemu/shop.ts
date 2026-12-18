import { annualShopPrize, redeemShopItem, shopItems, shopNumber, ShopError, type ShopKind } from "@features/nemu/shop.js"
import { button, buttons } from "@shared/buttons.js"
import { panelCard } from "@shared/panels.js"
import { ButtonStyle, LabelBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle, type Interaction } from "discord.js"
import { createEvent } from "#base"

const ephemeral = MessageFlags.Ephemeral

export async function handleShopInteraction(interaction: Interaction) {
  if ((!interaction.isButton() && !interaction.isModalSubmit()) || !interaction.guildId) return
  const [prefix, action, owner, item, edition, orderId] = interaction.customId.split("/")
  if (prefix !== "nemu-shop" || !Object.hasOwn(shopItems, item)) return
  const kind = item as ShopKind
  const { title, emoji, price, color } = shopItems[kind]
  const { guildId, user } = interaction
  if (user.id !== owner) {
    await interaction.reply({ content: "Abra sua própria vitrine com /nemu shop view.", flags: ephemeral })
    return
  }
  try {
    if (action === "buy" && interaction.isButton()) {
      if (kind === "steam") {
        await interaction.deferReply({ flags: ephemeral })
        const prize = await annualShopPrize(guildId, user.id)
        if (prize.state !== "available" || edition !== prize.edition) throw new ShopError("O presente desta edição não está disponível para você.")
        const confirm = button(`nemu-shop/confirm/${owner}/steam/${edition}/${interaction.id}`, "Confirmar resgate", ButtonStyle.Success)
        await interaction.editReply(panelCard(color, `${emoji} ${title}`,
          `Confirme o resgate por **${shopNumber.format(price)} Nemu Points**. A administração entrega o cartão em privado.`,
          [{ row: buttons(confirm) }]))
      } else {
        const field = new TextInputBuilder().setCustomId("detail").setRequired(true)
          .setStyle(kind === "ticket" ? TextInputStyle.Short : TextInputStyle.Paragraph)
          .setMaxLength(kind === "ticket" ? 180 : 350)
        const label = new LabelBuilder().setLabel(kind === "ticket" ? "Link ou ID do filme no TMDB" : "Qual é a sua ideia de sidequest?")
          .setDescription(`Ao enviar, você confirma o resgate por ${shopNumber.format(price)} Nemu Points.`)
          .setTextInputComponent(field)
        await interaction.showModal(new ModalBuilder().setTitle(title)
          .setCustomId(`nemu-shop/redeem/${owner}/${kind}/-/${interaction.id}`).addLabelComponents(label))
      }
      return
    }
    const submitting = interaction.isModalSubmit() && action === "redeem" && kind !== "steam"
    const confirming = interaction.isButton() && action === "confirm" && kind === "steam"
    if ((!submitting && !confirming) || !/^\d{17,20}$/.test(orderId)) return
    await interaction.deferReply({ flags: ephemeral })
    await redeemShopItem({
      id: orderId, guildId, userId: user.id, kind, edition,
      detail: submitting ? interaction.fields.getTextInputValue("detail") : undefined,
    })
    const next = kind === "ticket" ? "Seu filme tem um lugar reservado na próxima votação."
      : kind === "request" ? "Guardei seu pedido no caderno. A administração vai preparar a missão."
        : "O presente foi reservado para você. A administração vai combinar a entrega em privado."
    await interaction.editReply(panelCard(color, `${emoji} ${title} · Resgate registrado`,
      `${next}\n\nAcompanhe em /nemu shop orders.`))
  } catch (error) {
    if (!(error instanceof ShopError)) console.error("[Lojinha] Falha no resgate", guildId, error)
    const content = error instanceof ShopError ? error.message : "Não consegui concluir agora. Confira seus resgates antes de tentar novamente."
    if (interaction.deferred) await interaction.editReply(content)
    else if (!interaction.replied) await interaction.reply({ content, flags: ephemeral })
  }
}

export default createEvent({ name: "nemuShop", event: "interactionCreate", run: handleShopInteraction })
