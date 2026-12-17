import { brBuilder } from "@lib/text.js"
import { createContainer, createEmbed, createSection } from "@magicyan/discord"

/**
 * Container para lista de templates
 */
export function createTemplateListContainer(
  systemName: string,
  templatesInfo: string,
  totalTemplates: number,
) {
  return createEmbed({
    title: `📋 Templates do Sistema: ${systemName}`,
    description: templatesInfo,
    color: "#9b59b6",
    thumbnail: {
      url: "https://i.imgur.com/GjNu2Gv.png",
    },
    footer: {
      text: `Total: ${totalTemplates} template${totalTemplates !== 1 ? "s" : ""}`,
    },
  })
}

/**
 * Container para nenhum template no sistema
 */
export function createNoTemplatesInSystemContainer(systemName: string) {
  return createContainer(
    "#f39c12",
    createSection({
      content: brBuilder(
        "## ⚠️ Nenhum Template Encontrado",
        `O sistema \`${systemName}\` não possui templates configurados.`,
        "",
        "Configure um template com `/tempvoice template set`.",
      ),
      thumbnail: "https://i.imgur.com/GjNu2Gv.png",
    }),
  )
}

/**
 * Container para template não encontrado
 */
export function createTemplateNotFoundContainer(templateType: string, systemName: string) {
  return createContainer(
    "#e74c3c",
    createSection({
      content: brBuilder(
        "## ❌ Template Não Encontrado",
        `O template do tipo \`${templateType}\` não foi encontrado no sistema \`${systemName}\`.`,
        "",
        "Use `/tempvoice template set` para criar um novo template.",
      ),
      thumbnail: "https://i.imgur.com/GjNu2Gv.png",
    }),
  )
}

/**
 * Container para template removido
 */
export function createTemplateRemovedContainer(templateType: string, systemName: string) {
  return createContainer(
    "#2ecc71",
    createSection({
      content: brBuilder(
        "## ✅ Template Removido",
        `O template \`${templateType}\` foi removido do sistema \`${systemName}\` com sucesso!`,
        "",
        "Os canais criados com este template continuarão funcionando normalmente.",
      ),
      thumbnail: "https://i.imgur.com/GjNu2Gv.png",
    }),
  )
}

/**
 * Container para template criado/atualizado
 */
export function createTemplateSetContainer(
  templateType: string,
  systemName: string,
  nameTemplate: string,
  userLimit: number | null,
  bitrate: number | null,
  inheritVoiceSettings = false,
) {
  const limitText =
    userLimit === null && inheritVoiceSettings
      ? "👥 Limite herdado do canal de entrada"
      : userLimit
        ? `👥 Limite: ${userLimit} usuários`
        : "👥 Sem limite de usuários"
  const bitrateText =
    bitrate === null && inheritVoiceSettings
      ? "🎵 Bitrate herdado do canal de entrada"
      : bitrate
        ? `🎵 Bitrate: ${bitrate / 1000}kbps`
        : "🎵 Bitrate padrão"

  return createContainer(
    "#2ecc71",
    createSection({
      content: brBuilder(
        "## ✅ Template Configurado",
        `O template \`${templateType}\` foi configurado no sistema \`${systemName}\`!`,
        "",
        "**Configurações**",
        `📝 Nome: ${nameTemplate}`,
        limitText,
        bitrateText,
      ),
      thumbnail: "https://i.imgur.com/GjNu2Gv.png",
    }),
  )
}
