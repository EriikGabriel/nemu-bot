import { ActionRowBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder } from "discord.js"
import { prisma } from "#database"
import { button, buttons } from "../components/buttons.js"
import { formatAnnualDate } from "./festivityCalendar.js"

export async function calendarPanel(guildId: string, userId: string, requestedPage = 0) {
  const where = { guildId }
  const [items, settings] = await Promise.all([
    prisma.festivity.findMany({ where, orderBy: { startDay: "asc" }, select: { id: true, name: true, startDay: true, endDay: true } }),
    prisma.festivitySettings.findUnique({ where, select: { previewUntil: true, defaultKey: true } }),
  ])
  const pageCount = Math.max(1, Math.ceil(items.length / 15))
  const page = Math.min(Math.max(0, requestedPage), pageCount - 1)
  const options = items.slice(page * 15, (page + 1) * 15).map(item => ({
    label: item.name, value: item.id, description: `${formatAnnualDate(item.startDay)} a ${formatAnnualDate(item.endDay)}`,
  }))
  const active = settings?.previewUntil && settings.previewUntil.getTime() > Date.now()
  const embed = new EmbedBuilder().setColor(0x437854).setTitle("🗓️ Calendário de festividades")
    .setDescription(options.map(item => `**${item.description}** · ${item.label}`).join("\n") || "Cadastre a primeira festividade com /festivity set.")
    .setFooter({ text: `Horário de São Paulo · Página ${page + 1} de ${pageCount} · Ícone padrão ${settings?.defaultKey ? "salvo" : "pendente"}` })
  if (active) embed.addFields({ name: "Teste ativo", value: `Termina <t:${Math.floor(settings!.previewUntil!.getTime() / 1000)}:R>.` })
  const prefix = `festivity/${userId}/`
  const components = []
  if (options.length) components.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder().setCustomId(prefix + "select").setPlaceholder("Ver prévia de uma festividade").addOptions(options)))
  const actions = []
  if (page > 0) actions.push(button(prefix + "page/" + (page - 1), "Anterior"))
  if (page + 1 < pageCount) actions.push(button(prefix + "page/" + (page + 1), "Próxima"))
  actions.push(button(prefix + (active ? "restore" : "sync"), active ? "Restaurar calendário" : "Sincronizar agora"))
  components.push(buttons(...actions))
  return { embeds: [embed], components }
}

export function festivityPreview(item: { id: string, name: string, serverName: string | null, startDay: number, endDay: number, image: string }, userId: string) {
  const prefix = `festivity/${userId}/`
  const file = item.image.startsWith("data:image/png") ? "icon.png" : "icon.jpg"
  const embed = new EmbedBuilder().setColor(0x437854).setTitle(item.name).setThumbnail("attachment://" + file)
    .setDescription(`**Período anual** · ${formatAnnualDate(item.startDay)} a ${formatAnnualDate(item.endDay)}\n**Nome do servidor** · ${item.serverName ?? "Nome padrão"}`)
    .setFooter({ text: "Prévia privada. Aplicar um teste muda o visual do servidor para todos." })
  return { embeds: [embed], files: [{ attachment: Buffer.from(item.image.split(",")[1], "base64"), name: file }],
    components: [buttons(button(prefix + "test/" + item.id, "Aplicar teste por 2 min", ButtonStyle.Primary),
      button(prefix + "duration/" + item.id, "Escolher duração"), button(prefix + "remove/" + item.id, "Remover", ButtonStyle.Danger),
      button(prefix + "page/0", "Voltar ao calendário"))] }
}
