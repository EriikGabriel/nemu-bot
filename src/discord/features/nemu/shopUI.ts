import { fileURLToPath } from "node:url"
import { button, buttons } from "@shared/buttons.js"
import {
  AttachmentBuilder, ButtonStyle, ContainerBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder,
  MessageFlags, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder,
} from "discord.js"
import { shopItems, shopNumber, type AnnualShopPrize, type ShopKind } from "./shop.js"

const artwork = {
  ticket: "ingresso.webp",
  request: "pedido.webp",
  steam: "presente.webp",
} as const

function attachment(name: string) {
  return new AttachmentBuilder(fileURLToPath(new URL(`../../../../assets/nemu-shop/${name}`, import.meta.url)), { name })
}

function mysteryCard() {
  return new ContainerBuilder().setAccentColor(0x596685)
    .addSectionComponents(new SectionBuilder()
      .addTextDisplayComponents(new TextDisplayBuilder().setContent([
        "### 🔒 A Caixa da Última Página",
        "> Achei esta caixa no fundo do armário. Testei todas as chaves do Quartinho, até reparar que o ramo dourado da tampa é igual ao da capa do meu caderno de sidequests.",
        "> Quando eu escrever a última página do ano, só quem terminar em primeiro no ranking anual das minhas sidequests vai descobrir o que guardei aqui.",
        "> Até lá, fica na prateleira. E nada de sacudir, hein? — Nemu",
      ].join("\n\n")))
      .setThumbnailAccessory(new ThumbnailBuilder().setURL(`attachment://${artwork.steam}`).setDescription("Caixa fechada com uma fita verde")))
    .addActionRowComponents(buttons(button("nemu-shop/locked", "Caixa lacrada").setDisabled(true)))
}

export function shopCard(userId: string, balance: bigint, prize: AnnualShopPrize) {
  const edition = prize.state === "available" ? prize.edition : null
  const items: ShopKind[] = edition ? ["ticket", "request", "steam"] : ["ticket", "request"]
  const gallery = new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder()
    .setURL("attachment://vitrine.webp")
    .setDescription("Vitrine do Quartinho com um ingresso dourado, um envelope lacrado e uma caixa fechada."))
  const intro = new ContainerBuilder().setAccentColor(0x865fa1)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `## Lojinha da Nemu\n> Acendi a luz da vitrine! Trouxe algumas coisas que guardei nas minhas aventuras.\n\n**Seu saldo · ${shopNumber.format(balance)} Nemu Points**`,
    ))
    .addMediaGalleryComponents(gallery)

  return {
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] as never[] },
    files: [
      attachment("vitrine.webp"),
      ...items.map((kind) => attachment(artwork[kind])),
      ...(prize.state === "locked" ? [attachment(artwork.steam)] : []),
    ],
    components: [intro, ...items.map((kind) => {
      const { title, emoji, story, perk, price, color } = shopItems[kind]
      const missing = BigInt(price) - balance
      const affordable = missing <= 0n
      const actionLabel = affordable ? "Resgatar" : missing === 1n ? "Falta 1 ponto" : `Faltam ${shopNumber.format(missing)} pontos`
      const line = kind === "steam" && edition ? `\n-# Prêmio anual de sidequests · ${edition.slice(5, 9)}` : ""
      const action = button(
        `nemu-shop/buy/${userId}/${kind}/${kind === "steam" ? edition : "-"}`,
        actionLabel,
        affordable ? ButtonStyle.Primary : ButtonStyle.Secondary,
      ).setDisabled(!affordable)
      return new ContainerBuilder().setAccentColor(color)
        .addSectionComponents(new SectionBuilder()
          .addTextDisplayComponents(new TextDisplayBuilder().setContent(
            `### ${emoji} ${title}\n**${shopNumber.format(price)} Nemu Points**${line}\n\n*${story}*\n\n${perk}`,
          ))
          .setThumbnailAccessory(new ThumbnailBuilder().setURL(`attachment://${artwork[kind]}`).setDescription(title)))
        .addActionRowComponents(buttons(action))
    }), ...(prize.state === "locked" ? [mysteryCard()] : [])],
  }
}
