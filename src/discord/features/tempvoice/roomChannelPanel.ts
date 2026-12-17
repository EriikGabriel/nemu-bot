import {
  ActionRowBuilder,
  ButtonStyle,
  ContainerBuilder,
  escapeMarkdown,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  StringSelectMenuBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from "discord.js"
import { button, buttons } from "@shared/buttons.js"

export const roomMenuOptions = {
  settings: [
    { value: "config", label: "Alterar nome e limite", emoji: "⚙️" },
    { value: "bitrate", label: "Ajustar bitrate", emoji: "🎚️" },
    { value: "status", label: "Alterar status do canal", emoji: "💬" },
    { value: "save-profile", label: "Salvar perfil", emoji: "💾" },
  ],
  access: [
    { value: "privacy", label: "Alterar privacidade", emoji: "🔒" },
    { value: "invite", label: "Convidar", emoji: "✉️" },
    { value: "revoke", label: "Revogar convite", emoji: "↩️" },
    { value: "block", label: "Bloquear", emoji: "🚫" },
    { value: "unblock", label: "Desbloquear", emoji: "🔓" },
    { value: "kick", label: "Remover da sala", emoji: "🚪" },
    { value: "transfer", label: "Transferir dono", emoji: "👑" },
  ],
}

interface PairDetails {
  pairTopic: string | null
  pairTechnology: string | null
  pairGoal: string | null
  pairUrl: string | null
}

export function createRoomChannelPanel(
  channelId: string,
  avatarUrl: string,
  gameArtworkUrl: string | null,
  pair?: PairDetails,
) {
  const prefix = `tv-public/${channelId}`
  const menu = (group: keyof typeof roomMenuOptions, placeholder: string) =>
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId(`${prefix}/${group}`)
        .setPlaceholder(placeholder)
        .addOptions(roomMenuOptions[group]),
    )

  const details = pair?.pairTopic
    ? [
        "## 💻 Pair programming · Nemu",
        `**Tema** · ${escapeMarkdown(pair.pairTopic)}`,
        pair.pairTechnology && `**Tecnologia** · ${escapeMarkdown(pair.pairTechnology)}`,
        pair.pairGoal && `**Objetivo** · ${escapeMarkdown(pair.pairGoal)}`,
        pair.pairUrl && `**Contexto** · <${pair.pairUrl}>`,
      ].filter(Boolean).join("\n")
    : "## 🎙️ Sala temporária · Nemu"
  const card = new ContainerBuilder()
    .setAccentColor(0xfca620)
    .addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(
          new TextDisplayBuilder().setContent(
            `${details}\nUse os menus para gerenciar a sala. Os controles abrem em privado.`,
          ),
        )
        .setThumbnailAccessory(
          new ThumbnailBuilder()
            .setURL(gameArtworkUrl ?? avatarUrl)
            .setDescription(gameArtworkUrl ? "Imagem do jogo detectado" : "Avatar do Nemu"),
        ),
    )
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent("**Configurações**"))
    .addActionRowComponents(menu("settings", "Ajustes da sala e perfil"))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent("**Acesso e membros**"))
    .addActionRowComponents(menu("access", "Privacidade e acesso à sala"))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(
      buttons(
        button(`${prefix}/panel`, "Ver resumo privado", ButtonStyle.Secondary, "🔐"),
        button(`${prefix}/apply-profile`, "Aplicar perfil", ButtonStyle.Primary, "📂"),
      ),
    )

  return { flags: MessageFlags.IsComponentsV2 as const, components: [card], allowedMentions: { parse: [] } }
}
