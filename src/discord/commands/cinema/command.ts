import { createCommand } from "#base"
import { prisma } from "#database"
import { ActionRowBuilder, StringSelectMenuBuilder, ApplicationCommandOptionType as Option, ChannelType, PermissionFlagsBits, type Guild, type ChatInputCommandInteraction } from "discord.js"
import { addCinemaMovie, cinemaChannel, finishCinemaPoll, latestCinemaPoll, movieCard, openCinemaPoll, publishCinemaPoll, withCinemaLock } from "../../services/cinema.js"
import { parseCinemaSession } from "../../services/cinemaRules.js"
import { searchMovies } from "../../services/tmdb.js"

const command=createCommand({name:"cinema",description:"Organizar seleção de filmes e votação da noite de cinema",defaultMemberPermissions:["ManageGuild"],dmPermission:false})
async function execute(interaction:ChatInputCommandInteraction,run:(guild:Guild)=>Promise<void>){
  if(!interaction.guild||!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)){
    await interaction.reply({content:"Você precisa de Gerenciar servidor para organizar o cinema.",flags:["Ephemeral"]});return
  }
  await interaction.deferReply({flags:["Ephemeral"]})
  try{await withCinemaLock(interaction.guild.id,()=>run(interaction.guild!))}
  catch(error){console.error("[Cinema] Comando falhou:",error);await interaction.editReply(error instanceof Error&&!("code" in error)?error.message:"Não foi possível concluir. Confira o canal e as permissões do bot. Use /cinema status para conferir o estado salvo.")}
}
const movieOption={name:"movie_id",description:"ID do filme no TMDB (veja /cinema list ou search)",type:Option.Integer,required:true,minValue:1} as const
command.subcommand({name:"setup",description:"Escolher o canal de cartazes e a sala de voz do cinema",options:[
  {name:"channel",description:"Canal de texto para seleção, votação e cartaz fixado",type:Option.Channel,channelTypes:[ChannelType.GuildText],required:true},
  {name:"voice",description:"Sala de voz existente para a sessão",type:Option.Channel,channelTypes:[ChannelType.GuildVoice]},
],async run(interaction){await execute(interaction,async guild=>{
  const active=await prisma.cinemaPoll.findFirst({where:{guildId:guild.id,status:{in:["OPEN","TIE","NO_VOTES"]}}})
  if(active)throw new Error("Finalize ou cancele a votação atual antes de alterar os canais.")
  const channelId=interaction.options.getChannel("channel",true).id
  await cinemaChannel(guild,channelId)
  const voiceChannelId=interaction.options.getChannel("voice")?.id??null
  await prisma.cinemaSettings.upsert({where:{guildId:guild.id},create:{guildId:guild.id,channelId,voiceChannelId},update:{channelId,voiceChannelId}})
  await interaction.editReply("Cinema configurado! Use /cinema search para montar a seleção. O bot organiza a votação e o cartaz; vocês fazem a transmissão na sala.")
})}})
command.subcommand({name:"search",description:"Pesquisar filmes no TMDB e escolher um para a seleção",options:[{name:"query",description:"Título do filme (em português ou no idioma original)",type:Option.String,required:true,maxLength:100}],async run(interaction){await execute(interaction,async guild=>{
  if(!await prisma.cinemaSettings.findUnique({where:{guildId:guild.id}}))throw new Error("Configure /cinema setup primeiro.")
  const movies=await searchMovies(interaction.options.getString("query",true))
  if(!movies.length)throw new Error("Nenhum filme encontrado. Tente outro título.")
  await interaction.editReply({content:"Escolha o filme correto para adicionar à seleção (TMDB).",components:[new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`cinema/add/${interaction.user.id}`).setPlaceholder("Selecionar filme").addOptions(movies.map(movie=>({label:`${movie.title} (${movie.release_date.slice(0,4)||"sem ano"})`.slice(0,100),description:`TMDB ID: ${movie.id}`,value:String(movie.id)}))))]})
})}})
command.subcommand({name:"add",description:"Adicionar à seleção um filme pelo ID do TMDB",options:[movieOption],async run(interaction){await execute(interaction,async guild=>{
  const movie=await addCinemaMovie(guild,interaction.options.getInteger("movie_id",true))
  const settings=await prisma.cinemaSettings.findUniqueOrThrow({where:{guildId:guild.id}})
  const channel=await cinemaChannel(guild,settings.channelId)
  await channel.send({content:"🍿 **Na seleção para uma próxima noite de cinema**",embeds:[movieCard(movie)],allowedMentions:{parse:[]}})
  await interaction.editReply("Filme salvo na seleção e cartaz publicado. Alterações na seleção não mudam votações já abertas.")
})}})
command.subcommand({name:"list",description:"Ver os filmes da seleção para a próxima votação",async run(interaction){await execute(interaction,async guild=>{
  const movies=await prisma.cinemaMovie.findMany({where:{guildId:guild.id},orderBy:{title:"asc"},select:{tmdbId:true,title:true,year:true}})
  await interaction.editReply({content:movies.map(m=>`• ${m.title.slice(0,100)} (${m.year||"sem ano"}) · ID ${m.tmdbId}`).join("\n")||"Seleção vazia. Adicione filmes com /cinema search.",allowedMentions:{parse:[]}})
})}})
command.subcommand({name:"remove",description:"Remover um filme da seleção futura sem alterar votações em andamento",options:[movieOption],async run(interaction){await execute(interaction,async guild=>{
  const result=await prisma.cinemaMovie.deleteMany({where:{guildId:guild.id,tmdbId:interaction.options.getInteger("movie_id",true)}})
  await interaction.editReply(result.count?"Filme removido da seleção futura. Cartazes anteriores permanecem como histórico.":"Filme não encontrado na seleção.")
})}})
command.subcommand({name:"open",description:"Abrir votação com a seleção atual (2–10 filmes)",options:[
  {name:"duration",description:"Prazo em minutos (1–10080). Use 1 para testar",type:Option.Integer,minValue:1,maxValue:10080,required:true},
  {name:"session",description:"Data da sessão: AAAA-MM-DD HH:mm (São Paulo), após o fim da votação",type:Option.String,required:true},
],async run(interaction){await execute(interaction,async guild=>{
  const poll=await openCinemaPoll(guild,interaction.options.getInteger("duration",true),parseCinemaSession(interaction.options.getString("session",true)))
  await publishCinemaPoll(guild,poll.id)
  await interaction.editReply("Votação aberta no canal do cinema! Qualquer membro com acesso ao canal pode votar pelo menu e trocar o voto até o prazo.")
})}})
for(const action of ["close","cancel","choose"] as const){
 command.subcommand({name:action,description:action==="close"?"Encerrar a votação e apurar agora":action==="cancel"?"Cancelar a votação atual, sem substituir o filme em cartaz":"Resolver empate ou votação sem votos escolhendo um filme",options:action==="choose"?[movieOption]:[],async run(interaction){await execute(interaction,async guild=>{
   const poll=await latestCinemaPoll(guild.id)
   if(!poll)throw new Error("Nenhuma votação encontrada.")
   await finishCinemaPoll(guild.id,poll.id,action==="choose"?interaction.options.getInteger("movie_id",true):undefined,action==="cancel")
   await publishCinemaPoll(guild,poll.id)
   const updated=await latestCinemaPoll(guild.id)
   await interaction.editReply(updated?.status==="TIE"?"Empate! Consulte /cinema status e resolva com /cinema choose.":updated?.status==="NO_VOTES"?"Sem votos. Use /cinema choose para escolher ou /cinema cancel.":"Votação atualizada e cartaz sincronizado.")
 })}})
}
command.subcommand({name:"status",description:"Conferir o estado da votação e repetir uma publicação que falhou",async run(interaction){await execute(interaction,async guild=>{
  const poll=await latestCinemaPoll(guild.id)
  if(!poll)throw new Error("Nenhuma votação encontrada.")
  if(poll.status==="OPEN"&&poll.endsAt<=new Date())await finishCinemaPoll(guild.id,poll.id)
  await publishCinemaPoll(guild,poll.id)
  const current=await latestCinemaPoll(guild.id)
  const labels:Record<string,string>={OPEN:"aberta",TIE:"aguardando desempate",NO_VOTES:"sem votos, aguardando escolha",CLOSED:"encerrada",CANCELLED:"cancelada"}
  await interaction.editReply({content:`Votação ${labels[current!.status]}.\nPrazo: <t:${Math.floor(poll.endsAt.getTime()/1000)}:F>\nSessão: <t:${Math.floor(poll.sessionAt.getTime()/1000)}:F>\n${poll.options.map(o=>`${o.title.slice(0,100)} · ID ${o.tmdbId}`).join("\n")}`,allowedMentions:{parse:[]}})
})}})
