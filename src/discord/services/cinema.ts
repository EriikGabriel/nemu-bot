import { prisma } from "#database"
import { ActionRowBuilder, EmbedBuilder, StringSelectMenuBuilder, PermissionFlagsBits, type Client, type Guild } from "discord.js"
import cron from "node-cron"
import type { Prisma } from "../../database/prisma/client.js"
import { votingResult } from "./cinemaRules.js"
import { movieDetails } from "./tmdb.js"

const locks = new Map<string,Promise<unknown>>()
export async function withCinemaLock<T>(guildId:string,run:()=>Promise<T>) {
  const previous=locks.get(guildId)??Promise.resolve(), next=previous.catch(()=>{}).then(run)
  locks.set(guildId,next)
  try {return await next} finally {if(locks.get(guildId)===next) locks.delete(guildId)}
}
async function databaseLock(tx:Prisma.TransactionClient,guildId:string) {
  // Serializa votos e encerramento também no banco, sem manter transações durante chamadas ao Discord.
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${guildId}))`
}
export async function cinemaChannel(guild:Guild,channelId:string) {
  const channel=await guild.channels.fetch(channelId)
  if (!channel?.isTextBased()||!channel.isSendable()||channel.isThread()) throw new Error("Configure um canal de texto acessível com /cinema setup.")
  const me=await guild.members.fetchMe()
  const permissions=channel.permissionsFor(me)
  if(!permissions?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.SendMessages,PermissionFlagsBits.EmbedLinks,PermissionFlagsBits.ReadMessageHistory])) throw new Error("O bot precisa de Ver canal, Enviar mensagens, Inserir links e Ler histórico no canal do cinema.")
  return channel
}
type CardMovie={tmdbId:number;title:string;year:string;overview:string;runtime:number|null;posterUrl:string|null;trailerUrl:string|null}
export function movieCard(movie:CardMovie) {
  const embed=new EmbedBuilder().setColor(0x9b2035).setTitle(`${movie.title} ${movie.year?`(${movie.year})`:""}`.slice(0,256)).setURL(`https://www.themoviedb.org/movie/${movie.tmdbId}`)
    .setDescription(movie.overview||"Sinopse não disponível em português.")
    .addFields({name:"Duração",value:movie.runtime?`${movie.runtime} minutos`:"Não informada",inline:true},{name:"TMDB ID",value:String(movie.tmdbId),inline:true})
    .setFooter({text:"Dados e imagens: TMDB. Este produto usa a API TMDB, mas não é endossado ou certificado pelo TMDB."})
  if(movie.posterUrl) embed.setImage(movie.posterUrl)
  if(movie.trailerUrl) embed.addFields({name:"Trailer",value:`[Assistir no YouTube](${movie.trailerUrl})`})
  return embed
}
export async function addCinemaMovie(guild:Guild,tmdbId:number) {
  const settings=await prisma.cinemaSettings.findUnique({where:{guildId:guild.id}})
  if(!settings) throw new Error("Configure /cinema setup primeiro.")
  const existing=await prisma.cinemaMovie.findUnique({where:{guildId_tmdbId:{guildId:guild.id,tmdbId}}})
  if(!existing && await prisma.cinemaMovie.count({where:{guildId:guild.id}})>=10) throw new Error("A seleção aceita até 10 filmes. Remova um com /cinema remove.")
  const movie=await movieDetails(tmdbId)
  await prisma.cinemaMovie.upsert({where:{guildId_tmdbId:{guildId:guild.id,tmdbId}},create:{guildId:guild.id,...movie},update:movie})
  return movie
}
export async function openCinemaPoll(guild:Guild,minutes:number,sessionAt:Date) {
  if(!Number.isInteger(minutes)||minutes<1||minutes>10080) throw new Error("Informe duração de 1 a 10080 minutos (7 dias).")
  const endsAt=new Date(Date.now()+minutes*60000)
  if(sessionAt<=endsAt) throw new Error("A sessão precisa ser depois do encerramento da votação.")
  const settings=await prisma.cinemaSettings.findUniqueOrThrow({where:{guildId:guild.id}})
  const channel=await cinemaChannel(guild,settings.channelId)
  const me=await guild.members.fetchMe()
  // PinMessages é o nome atual da permissão no discord.js; ManageMessages continua aceito em versões anteriores.
  const pinPermission=PermissionFlagsBits.PinMessages??PermissionFlagsBits.ManageMessages
  if(!channel.permissionsFor(me)?.has(pinPermission)) throw new Error("O bot precisa de Fixar mensagens no canal para manter o vencedor em cartaz.")
  return prisma.$transaction(async tx=>{
    await databaseLock(tx,guild.id)
    const active=await tx.cinemaPoll.findFirst({where:{guildId:guild.id,OR:[{status:{in:["OPEN","TIE","NO_VOTES"]}},{needsPublish:true}]}})
    if(active) throw new Error("Há uma votação aberta ou aguardando escolha. Use /cinema status, choose ou cancel.")
    const movies=await tx.cinemaMovie.findMany({where:{guildId:guild.id},orderBy:{title:"asc"}})
    if(movies.length<2) throw new Error("Selecione pelo menos dois filmes com /cinema search ou add.")
    return tx.cinemaPoll.create({data:{guildId:guild.id,channelId:settings.channelId,voiceChannelId:settings.voiceChannelId,endsAt,sessionAt,
      options:{create:movies.map(({id:_id,guildId:_guildId,...movie})=>movie)}}})
  })
}
export async function castCinemaVote(guildId:string,pollId:string,userId:string,optionId:string) {
  return prisma.$transaction(async tx=>{
    await databaseLock(tx,guildId)
    const poll=await tx.cinemaPoll.findUnique({where:{id:pollId},include:{options:{select:{id:true}}}})
    if(!poll||poll.guildId!==guildId||poll.status!=="OPEN"||poll.endsAt<=new Date()) throw new Error("Esta votação já terminou ou não pertence a este servidor.")
    if(!poll.options.some(option=>option.id===optionId)) throw new Error("Opção inválida para esta votação.")
    await tx.cinemaVote.upsert({where:{pollId_userId:{pollId,userId}},create:{pollId,userId,optionId},update:{optionId}})
  })
}
export async function finishCinemaPoll(guildId:string,pollId:string,choice?:number,cancel=false) {
  return prisma.$transaction(async tx=>{
    await databaseLock(tx,guildId)
    const poll=await tx.cinemaPoll.findUniqueOrThrow({where:{id:pollId},include:{options:true,votes:{select:{optionId:true}}}})
    if(poll.guildId!==guildId) throw new Error("Votação de outro servidor.")
    if(!["OPEN","TIE","NO_VOTES"].includes(poll.status)) return poll
    if(cancel) return tx.cinemaPoll.update({where:{id:pollId},data:{status:"CANCELLED",needsPublish:true}})
    const result=votingResult(poll.options.map(o=>o.id),poll.votes)
    let winnerId=result.winnerId
    if(choice!==undefined) {
      if(poll.status==="OPEN") throw new Error("Encerre a votação antes de escolher o vencedor.")
      const option=poll.options.find(o=>o.tmdbId===choice)
      if(!option || poll.status==="TIE"&&!result.leaders.includes(option.id)) throw new Error("Escolha um filme empatado; sem votos, escolha qualquer opção da votação.")
      winnerId=option.id
    }
    return tx.cinemaPoll.update({where:{id:pollId},data:{status:winnerId?"CLOSED":result.status,winnerId,needsPublish:true}})
  })
}
export async function publishCinemaPoll(guild:Guild,pollId:string) {
  const poll=await prisma.cinemaPoll.findUniqueOrThrow({where:{id:pollId},include:{options:true,votes:{select:{optionId:true}}}})
  if(poll.guildId!==guild.id) throw new Error("Votação de outro servidor.")
  const channel=await cinemaChannel(guild,poll.channelId)
  const result=votingResult(poll.options.map(o=>o.id),poll.votes)
  const winner=poll.options.find(o=>o.id===poll.winnerId)
  const session=`Sessão: <t:${Math.floor(poll.sessionAt.getTime()/1000)}:F>${poll.voiceChannelId?` · <#${poll.voiceChannelId}>`:""}`
  const open=poll.status==="OPEN"
  const status=open?`🗳️ **Escolha o filme da noite!**\nVotação até <t:${Math.floor(poll.endsAt.getTime()/1000)}:F>. Cada membro tem um voto e pode trocá-lo até o prazo.`
    :winner?"🎬 **EM CARTAZ — Filme escolhido para nossa noite de cinema!**"
    :poll.status==="CANCELLED"?"🚫 Votação cancelada."
    :poll.status==="TIE"?"⚖️ Empate! A organização precisa desempatar com /cinema choose."
    :"Nenhum voto recebido. A organização pode escolher com /cinema choose."
  const tally=open?"":`\n\n**Resultado**\n${poll.options.map(o=>`${o.title.slice(0,80)} — ${result.counts.get(o.id)} voto(s) · ID ${o.tmdbId}`).join("\n")}`
  const embeds=winner?[movieCard(winner)]:poll.options.map((o,index)=>movieCard({...o,title:o.title.slice(0,100),overview:o.overview.slice(0,150)}).setImage(null).setThumbnail(o.posterUrl).setFooter(index===0?{text:"Dados e imagens: TMDB. Este produto usa a API TMDB, mas não é endossado ou certificado pelo TMDB."}:null))
  const components=open?[new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`cinema/vote/${poll.id}`).setPlaceholder("Escolha seu filme").addOptions(poll.options.map(o=>({label:`${o.title} (${o.year||"sem ano"})`.slice(0,100),value:o.id}))))]:[]
  const payload={content:`${status}\n${session}${tally}`.slice(0,2000),embeds,components,allowedMentions:{parse:[] as never[]}}
  let message=poll.messageId?await channel.messages.fetch(poll.messageId).catch(error=>{if(error.code===10008)return null;throw error}):null
  if(message) await message.edit(payload)
  else {
    message=await channel.send({...payload,nonce:poll.id.replaceAll("-","").slice(0,25),enforceNonce:true})
    await prisma.cinemaPoll.update({where:{id:poll.id},data:{messageId:message.id}})
  }
  if(winner) {
    if(!message.pinned) await message.pin("Filme vencedor da votação")
    const settings=await prisma.cinemaSettings.findUnique({where:{guildId:guild.id}})
    if(settings?.posterMessageId && settings.posterMessageId!==message.id) {
      // Só remove a fixação do cartaz anterior criado pelo bot.
      const previousPoll=await prisma.cinemaPoll.findFirst({where:{guildId:guild.id,messageId:settings.posterMessageId}})
      if(previousPoll) {
        const previousChannel=await guild.channels.fetch(previousPoll.channelId).catch(error=>{if(error.code===10003)return null;throw error})
        const previous=previousChannel?.isTextBased()?await previousChannel.messages.fetch(settings.posterMessageId).catch(error=>{if(error.code===10008)return null;throw error}):null
        if(previous?.pinned) await previous.unpin("Novo filme em cartaz")
      }
    }
    await prisma.cinemaSettings.update({where:{guildId:guild.id},data:{posterMessageId:message.id}})
  }
  await prisma.cinemaPoll.update({where:{id:poll.id},data:{needsPublish:false}})
}
export async function latestCinemaPoll(guildId:string) {
  return prisma.cinemaPoll.findFirst({where:{guildId},orderBy:{createdAt:"desc"},include:{options:true,votes:{select:{optionId:true}}}})
}
export async function recoverCinemaPolls(client:Client) {
    try {
      const polls=await prisma.cinemaPoll.findMany({where:{OR:[{status:"OPEN"},{needsPublish:true}]},select:{id:true,guildId:true,status:true,endsAt:true,needsPublish:true},orderBy:{createdAt:"asc"},take:100})
      for(const poll of polls) {
        const guild=client.guilds.cache.get(poll.guildId)
        if(!guild)continue
        try {await withCinemaLock(guild.id,async()=>{
          if(poll.status==="OPEN"&&poll.endsAt<=new Date()) await finishCinemaPoll(guild.id,poll.id)
          const current=await prisma.cinemaPoll.findUniqueOrThrow({where:{id:poll.id},select:{needsPublish:true}})
          if(current.needsPublish) await publishCinemaPoll(guild,poll.id)
        })} catch(error){console.error(`[Cinema] Falha na votação ${poll.id}:`,error)}
      }
    } catch(error){console.error("[Cinema] Falha ao recuperar votações:",error)}
}
let started=false
export async function startCinemaJob(client:Client) {
  if(started)return
  started=true
  cron.schedule("* * * * *",()=>recoverCinemaPolls(client),{noOverlap:true,timezone:"America/Sao_Paulo"})
  await recoverCinemaPolls(client)
}
