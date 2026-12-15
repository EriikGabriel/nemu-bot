import { calendarPanel } from "../../services/festivityUI.js"
import { canManage } from "../../services/commandAccess.js"
import { createCommand } from "#base"
import { prisma } from "#database"
import { ApplicationCommandOptionType as Option, type ChatInputCommandInteraction, type Guild } from "discord.js"
import { ensureDefaultIcon, ensureDefaultName, iconKey, readIcon, syncFestivity, withFestivityLock } from "../../services/festivity.js"
import { formatAnnualDate, overlaps, parseAnnualDate } from "../../services/festivityCalendar.js"

const command = createCommand({ name: "festivity", description: "Gerenciar nome e ícone do servidor em datas festivas", dmPermission: false })
async function execute(interaction: ChatInputCommandInteraction, run: (guild: Guild) => Promise<void>) {
  if (!interaction.guild || !canManage(interaction, "festivity")) {
    await interaction.reply({ content: "Somente administradores, moderadores e responsáveis pelas festividades podem usar este comando.", flags: ["Ephemeral"] }); return
  }
  await interaction.deferReply({ flags: ["Ephemeral"] })
  try {
    await withFestivityLock(interaction.guild.id, () => run(interaction.guild!))
  } catch (error) {
    console.error("[Festivity] Comando falhou:",error)
    await interaction.editReply(error instanceof Error && !("code" in error) ? error.message : "Não foi possível concluir. Confira as permissões do bot, a imagem e os logs.")
  }
}
const nameOption = { name: "name", description: "Nome da festividade", type: Option.String, required: true, maxLength: 80 } as const
const imageUrlOption = { name: "image_url", description: "Link HTTPS do CDN do Discord para uma imagem PNG, JPEG ou WebP de até 10 MB", type: Option.String } as const
const serverNameOption = { name: "server_name", description: "Nome completo do servidor, com emojis se quiser", type: Option.String, minLength: 2, maxLength: 100 } as const
function readServerName(interaction: ChatInputCommandInteraction) {
  const name = interaction.options.getString("server_name")?.trim()
  if (name !== undefined && name.length < 2) throw new Error("O nome do servidor precisa ter pelo menos 2 caracteres.")
  return name
}
command.subcommand({
  name: "set", description: "Cadastrar ou atualizar uma festividade anual com ícone e nome opcional",
  options: [nameOption,
    { name: "start", description: "Primeiro dia (DD/MM, inclusive)", type: Option.String, required: true },
    { name: "end", description: "Último dia (DD/MM, inclusive)", type: Option.String, required: true },
    { ...imageUrlOption, required: true },
    serverNameOption,
  ],
  async run(interaction) {
    await execute(interaction, async guild => {
      const name = interaction.options.getString("name",true).trim()
      if (!name) throw new Error("Informe um nome para a festividade.")
      const serverName = readServerName(interaction) ?? null
      const range = { startDay: parseAnnualDate(interaction.options.getString("start",true)), endDay: parseAnnualDate(interaction.options.getString("end",true)) }
      const existing = await prisma.festivity.findMany({ where: { guildId: guild.id }, select:{name:true,startDay:true,endDay:true} })
      if (existing.some(item => item.name !== name && overlaps(range,item))) throw new Error("Este período coincide com outra festividade. Ajuste as datas antes de salvar.")
      if (existing.length >= 30 && !existing.some(item => item.name === name)) throw new Error("O limite é de 30 festividades por servidor.")
      const image = await readIcon(interaction.options.getString("image_url", true))
      await ensureDefaultIcon(guild)
      if (serverName) await ensureDefaultName(guild)
      await prisma.festivity.upsert({ where: { guildId_name: { guildId: guild.id, name } }, create: { guildId: guild.id, name, ...range, image, serverName }, update: { ...range, image, serverName } })
      const result = await syncFestivity(guild)
      await interaction.editReply(`Festividade salva, de ${formatAnnualDate(range.startDay)} a ${formatAnnualDate(range.endDay)}, repetindo todo ano. ${result}`)
    })
  },
})
command.subcommand({
  name: "default", description: "Salvar o nome ou ícone padrão para restaurar após festividades", options:[imageUrlOption, serverNameOption],
  async run(interaction) {
    await execute(interaction, async guild => {
      const imageUrl = interaction.options.getString("image_url")
      const defaultName = readServerName(interaction)
      if (!imageUrl && !defaultName) throw new Error("Informe o nome padrão, informe o link do ícone padrão ou envie os dois.")
      const image = imageUrl ? await readIcon(imageUrl) : undefined
      const data = { defaultName, defaultImage: image, defaultKey: image ? iconKey(image) : undefined }
      await prisma.festivitySettings.upsert({ where: { guildId: guild.id }, create: { guildId: guild.id, ...data }, update: data })
      await interaction.editReply(`Padrão salvo. ${await syncFestivity(guild)}`)
    })
  },
})
command.subcommand({
  name: "panel", description: "Ver o calendário, conferir ícones e testar festividades",
  async run(interaction) {
    await execute(interaction, async guild => {
      await interaction.editReply(await calendarPanel(guild.id, interaction.user.id))
    })
  },
})
