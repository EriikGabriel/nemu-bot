import { createCommand } from "#base"
import { prisma } from "#database"
import { ApplicationCommandOptionType as Option, PermissionFlagsBits, type ChatInputCommandInteraction, type Guild } from "discord.js"
import { ensureDefaultIcon, iconKey, readIcon, syncFestivity, withFestivityLock } from "../../services/festivity.js"
import { formatAnnualDate, overlaps, parseAnnualDate } from "../../services/festivityCalendar.js"

const command = createCommand({ name: "festivity", description: "Gerenciar ícones do servidor em datas festivas", defaultMemberPermissions: ["ManageGuild"], dmPermission: false })
async function execute(interaction: ChatInputCommandInteraction, run: (guild: Guild) => Promise<void>) {
  if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: "Você precisa de Gerenciar servidor para configurar festividades.", flags: ["Ephemeral"] }); return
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
command.subcommand({
  name: "set", description: "Cadastrar ou atualizar uma festividade anual e sua imagem",
  options: [nameOption,
    { name: "start", description: "Primeiro dia (DD/MM, inclusive)", type: Option.String, required: true },
    { name: "end", description: "Último dia (DD/MM, inclusive)", type: Option.String, required: true },
    { name: "image", description: "Ícone PNG ou JPEG até 256 KB, preferencialmente 512×512", type: Option.Attachment, required: true },
  ],
  async run(interaction) {
    await execute(interaction, async guild => {
      const name = interaction.options.getString("name",true).trim()
      if (!name) throw new Error("Informe um nome para a festividade.")
      const range = { startDay: parseAnnualDate(interaction.options.getString("start",true)), endDay: parseAnnualDate(interaction.options.getString("end",true)) }
      const existing = await prisma.festivity.findMany({ where: { guildId: guild.id }, select:{name:true,startDay:true,endDay:true} })
      if (existing.some(item => item.name !== name && overlaps(range,item))) throw new Error("Este período coincide com outra festividade. Ajuste as datas antes de salvar.")
      if (existing.length >= 30 && !existing.some(item => item.name === name)) throw new Error("O limite é de 30 festividades por servidor.")
      const image = await readIcon(interaction.options.getAttachment("image",true))
      await ensureDefaultIcon(guild)
      await prisma.festivity.upsert({ where: { guildId_name: { guildId: guild.id, name } }, create: { guildId: guild.id, name, ...range, image }, update: { ...range, image } })
      const result = await syncFestivity(guild)
      await interaction.editReply(`Festividade salva, de ${formatAnnualDate(range.startDay)} a ${formatAnnualDate(range.endDay)}, repetindo todo ano. ${result}`)
    })
  },
})
command.subcommand({
  name: "list", description: "Listar períodos e o estado do teste temporário",
  async run(interaction) {
    await execute(interaction, async guild => {
      const items = await prisma.festivity.findMany({ where: { guildId: guild.id }, orderBy: { startDay: "asc" }, select: { name:true,startDay:true,endDay:true } })
      const settings = await prisma.festivitySettings.findUnique({ where: { guildId: guild.id }, select:{defaultKey:true,previewUntil:true} })
      const lines = items.map(item => `• ${item.name}: ${formatAnnualDate(item.startDay)}–${formatAnnualDate(item.endDay)} (anual)`)
      const preview = settings?.previewUntil && settings.previewUntil > new Date() ? `\nTeste até ${settings.previewUntil.toLocaleString("pt-BR",{timeZone:"America/Sao_Paulo"})} (São Paulo).` : ""
      await interaction.editReply({ content: `Calendário: America/Sao_Paulo. Ícone padrão: ${settings?.defaultKey ? "salvo" : "não configurado"}.${preview}\n${lines.slice(0,15).join("\n") || "Nenhuma festividade cadastrada."}`, allowedMentions:{parse:[]} })
      if (lines.length>15) await interaction.followUp({content:lines.slice(15).join("\n"),flags:["Ephemeral"],allowedMentions:{parse:[]}})
    })
  },
})
command.subcommand({
  name: "remove", description: "Remover festividade e recalcular o ícone ativo", options:[nameOption],
  async run(interaction) {
    await execute(interaction, async guild => {
      const result = await prisma.festivity.deleteMany({ where: { guildId: guild.id, name: interaction.options.getString("name",true).trim() } })
      if (!result.count) throw new Error("Festividade não encontrada. Consulte /festivity list.")
      await interaction.editReply(`Festividade removida. ${await syncFestivity(guild)}`)
    })
  },
})
command.subcommand({
  name: "default", description: "Salvar a imagem padrão para restaurar após festividades", options:[{name:"image",description:"Ícone padrão PNG ou JPEG até 256 KB",type:Option.Attachment,required:true}],
  async run(interaction) {
    await execute(interaction, async guild => {
      const image=await readIcon(interaction.options.getAttachment("image",true))
      await prisma.festivitySettings.upsert({where:{guildId:guild.id},create:{guildId:guild.id,defaultImage:image,defaultKey:iconKey(image)},update:{defaultImage:image,defaultKey:iconKey(image)}})
      await interaction.editReply(`Ícone padrão salvo. ${await syncFestivity(guild)}`)
    })
  },
})
command.subcommand({
  name:"preview",description:"Visualizar uma imagem cadastrada sem alterar o servidor",options:[nameOption],
  async run(interaction) {
    await execute(interaction, async guild => {
      const item=await prisma.festivity.findUnique({where:{guildId_name:{guildId:guild.id,name:interaction.options.getString("name",true).trim()}}})
      if (!item) throw new Error("Festividade não encontrada.")
      await interaction.editReply({content:`Prévia: ${item.name}`,files:[{attachment:Buffer.from(item.image.split(",")[1],"base64"),name:item.image.startsWith("data:image/png")?"icon.png":"icon.jpg"}],allowedMentions:{parse:[]}})
    })
  },
})
command.subcommand({
  name:"test",description:"Aplicar uma festividade temporariamente e restaurar o calendário",options:[nameOption,{name:"minutes",description:"Duração do teste (1–30 minutos; padrão: 2)",type:Option.Integer,minValue:1,maxValue:30}],
  async run(interaction) {
    await execute(interaction, async guild => {
      const item=await prisma.festivity.findUnique({where:{guildId_name:{guildId:guild.id,name:interaction.options.getString("name",true).trim()}}})
      if (!item) throw new Error("Festividade não encontrada.")
      await ensureDefaultIcon(guild)
      const minutes=interaction.options.getInteger("minutes")??2
      await prisma.festivitySettings.update({where:{guildId:guild.id},data:{previewImage:item.image,previewUntil:new Date(Date.now()+minutes*60000)}})
      await syncFestivity(guild)
      await interaction.editReply(`Teste aplicado por ${minutes} minuto(s). Depois o calendário será restaurado na próxima verificação. Use /festivity sync para encerrar agora.`)
    })
  },
})
command.subcommand({
  name:"sync",description:"Encerrar o teste e aplicar imediatamente o ícone correto do calendário",
  async run(interaction) {
    await execute(interaction, async guild => {
      await prisma.festivitySettings.updateMany({where:{guildId:guild.id},data:{previewImage:null,previewUntil:null}})
      await interaction.editReply(await syncFestivity(guild))
    })
  },
})
