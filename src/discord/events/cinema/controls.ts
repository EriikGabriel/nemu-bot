import { createEvent } from "#base"
import { prisma } from "#database"
import { PermissionFlagsBits } from "discord.js"
import { addCinemaMovie, castCinemaVote, cinemaChannel, movieCard, withCinemaLock } from "../../services/cinema.js"

export default createEvent({name:"cinemaControls",event:"interactionCreate",async run(interaction){
 if(!interaction.isStringSelectMenu()||!interaction.customId.startsWith("cinema/")||!interaction.guild)return
 await interaction.deferReply({flags:["Ephemeral"]})
 try {
  const [,action,id]=interaction.customId.split("/")
  if(action==="vote"){
   if(interaction.user.bot)throw new Error("Apenas membros podem votar.")
   const poll=await prisma.cinemaPoll.findUnique({where:{id},select:{channelId:true,guildId:true}})
   if(!poll||poll.guildId!==interaction.guild.id)throw new Error("Votação de outro servidor.")
   const channel=await cinemaChannel(interaction.guild,poll.channelId)
   const member=await interaction.guild.members.fetch(interaction.user.id)
   if(!channel.permissionsFor(member)?.has(PermissionFlagsBits.ViewChannel))throw new Error("Você não tem acesso ao canal da votação.")
   await castCinemaVote(interaction.guild.id,id,interaction.user.id,interaction.values[0])
   await interaction.editReply("🎟️ Voto registrado! Você pode escolher outro filme até o encerramento; somente o último voto conta.")
  }else if(action==="add"){
   if(interaction.user.id!==id||!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild))throw new Error("Somente o organizador que abriu a busca pode adicionar o filme.")
   await withCinemaLock(interaction.guild.id,async()=>{
    const movie=await addCinemaMovie(interaction.guild!,Number(interaction.values[0]))
    const settings=await prisma.cinemaSettings.findUniqueOrThrow({where:{guildId:interaction.guild!.id}})
    const channel=await cinemaChannel(interaction.guild!,settings.channelId)
    await channel.send({content:"🍿 **Na seleção para uma próxima noite de cinema**",embeds:[movieCard(movie)],allowedMentions:{parse:[]}})
    await interaction.editReply("Filme salvo e cartaz publicado! A seleção só afeta votações futuras.")
   })
  }else throw new Error("Controle inválido.")
 }catch(error){console.error("[Cinema] Controle falhou:",error);await interaction.editReply(error instanceof Error&&!("code" in error)?error.message:"Não foi possível concluir. Peça à organização para conferir /cinema status e as permissões.")}
}})
