import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PermissionFlagsBits as P, PermissionsBitField, Collection, VoiceChannel } from 'discord.js'
process.env.DATABASE_URL ||= 'postgresql://test:test@localhost/test'
const { prisma } = await import('../build/database/index.js')
const { accessOverwrites, authorize, serialize, settleChannel, cancelDeletion, noteJoin, noteLeave } = await import('../build/discord/services/tempvoice.js')
const guild = {
  id:'guild', client: { user: { id:'bot' } },
  roles: { cache: new Collection([
    ['guild',{id:'guild', permissions: new PermissionsBitField()}],
    ['member',{id:'member', permissions:new PermissionsBitField([P.Connect,P.ViewChannel])}],
    ['mod',{id:'mod', permissions:new PermissionsBitField(P.ManageChannels)}],
  ]) },
}
const permits = (overwrite, permission) => overwrite.allow.includes(permission)
const denies = (overwrite, permission) => overwrite.deny.includes(permission)

test('closed/hidden deny role allows; guests override; blocked users denied; moderator and owner retained', () => {
  for (const mode of ['OPEN','CLOSED','HIDDEN']) {
    const overwrites = accessOverwrites(guild,'owner',mode,[{userId:'guest',kind:'ALLOW'},{userId:'blocked',kind:'BLOCK'}])
    const at = id => overwrites.find(o=>o.id===id)
    assert.equal(permits(at('member'),P.Connect),mode==='OPEN')
    assert.equal(denies(at('member'),P.Connect),mode!=='OPEN')
    assert.equal(denies(at('member'),P.ViewChannel),mode==='HIDDEN')
    for (const id of ['owner','bot','mod','guest']) assert.ok(permits(at(id),P.Connect))
    assert.ok(denies(at('blocked'),P.Connect))
    assert.ok(denies(at('blocked'),P.ViewChannel))
    assert.ok(denies(at('owner'),P.ManageRoles))
  }
})
test('creation lock serializes simultaneous work and recovers from failure', async () => {
  let active=0, maximum=0
  await Promise.all(Array.from({length:8},()=>serialize('create:test',async()=>{
    active++; maximum=Math.max(maximum,active); await new Promise(r=>setTimeout(r,2)); active--
  })))
  assert.equal(maximum,1)
  await assert.rejects(serialize('create:test',async()=>{throw Error('failed')}))
  assert.equal(await serialize('create:test',async()=>42),42)
})
test('authorization rejects strangers, former owners and other guilds', async () => {
  prisma.tempVoiceChannel.findUnique = async()=>({ownerId:'owner',systemId:'system',access:[]})
  prisma.tempVoiceSystem.findUnique = async()=>({guildId:'guild'})
  const member = id=>({id,guild,permissions:new PermissionsBitField()})
  await assert.rejects(authorize(member('stranger'),'room'),/Somente/)
  await assert.rejects(authorize({...member('mod'),permissions:new PermissionsBitField(P.ManageChannels)},'room','old-owner'),/dono mudou/)
  await assert.rejects(authorize(member('former-owner'),'room'),/Somente/)
  await assert.rejects(authorize({...member('owner'),guild:{...guild,id:'other'}},'room'),/outro servidor/)
})
function channel(members) {
  const voice=Object.create(VoiceChannel.prototype)
  Object.defineProperties(voice, {
    id:{value:'room'}, name:{value:'Sala'}, userLimit:{value:0}, guild:{value:guild},
    members:{get:()=>members},
    permissionOverwrites:{value:{set:async()=>{}}},
    send:{value:async()=>({id:'panel'})},
  })
  return voice
}
test('owner transfer chooses longest present human; restart falls back to smallest ID', async () => {
  let owner='gone'
  prisma.tempVoiceChannel.findUnique = async()=>({ownerId:owner,channelId:'room',systemId:'system',privacy:'OPEN',access:[],lastActiveAt:new Date(),system:{deleteDelay:5}})
  prisma.tempVoiceChannel.findUniqueOrThrow = prisma.tempVoiceChannel.findUnique
  prisma.tempVoiceAccess.deleteMany = async()=>({count:0})
  prisma.tempVoiceChannel.update = async({data})=>{if(data.ownerId) owner=data.ownerId; return {}}
  prisma.$transaction=async(items)=>Promise.all(items)
  const members = new Collection([['20',{id:'20',user:{bot:false}}],['10',{id:'10',user:{bot:false}}],['5',{id:'5',user:{bot:true}}]])
  const voice=channel(members)
  await settleChannel(voice); assert.equal(owner,'10')
  owner='gone'; noteJoin('room','20'); await new Promise(r=>setTimeout(r,2)); noteJoin('room','10')
  await settleChannel(voice); assert.equal(owner,'20')
  noteLeave('room','20'); noteLeave('room','10')
})
test('empty-room deletion is cancelled by reentry and survives reconciliation',async()=>{
  let deleted=0, rows=0
  const members=new Collection()
  const voice=channel(members)
  Object.defineProperty(voice,'delete',{value:async()=>{deleted++}})
  guild.channels={fetch:async()=>voice}
  prisma.tempVoiceChannel.findUnique=async()=>({ownerId:'10',systemId:'system',lastActiveAt:new Date(),system:{deleteDelay:0.03}})
  prisma.tempVoiceChannel.deleteMany=async()=>{rows++;return {count:1}}
  await settleChannel(voice)
  cancelDeletion('room'); members.set('10',{id:'10',user:{bot:false}})
  await settleChannel(voice)
  await new Promise(r=>setTimeout(r,50)); assert.equal(deleted,0)
  members.clear(); await settleChannel(voice)
  await new Promise(r=>setTimeout(r,70)); assert.equal(deleted,1); assert.equal(rows,1)
})

test('estado explícito pode ser repetido e autocomplete consulta apenas sistemas deste servidor', async () => {
  const { command } = await import('../build/discord/commands/tempvoice/command.js')
  await import('../build/discord/commands/tempvoice/system/state.js')
  const { systemChoices } = await import('../build/discord/events/tempvoice/autocomplete.js')
  const writes = []
  const interaction = {
    guild: { id:'guild' }, memberPermissions: { has:()=>true },
    options:{ getString:()=>'Jogos', getBoolean:()=>false, getFocused:()=>'jog' }, reply:async()=>{},
  }
  prisma.tempVoiceSystem.updateMany = async args => { writes.push(args); return {count:1} }
  const state = command.modules.find(module => module.group === 'system' && module.name === 'state')
  await state.run(interaction)
  await state.run(interaction)
  assert.deepEqual(writes, Array(2).fill({where:{guildId:'guild', name:'Jogos'}, data:{enabled:false}}))
  prisma.tempVoiceSystem.findMany = async ({where}) => {
    assert.deepEqual(where,{guildId:'guild', name:{contains:'jog',mode:'insensitive'}})
    return [{name:'Jogos'}]
  }
  assert.deepEqual(await systemChoices(interaction), [{name:'Jogos',value:'Jogos'}])
  interaction.memberPermissions.has = () => false
  assert.deepEqual(await systemChoices(interaction), [])
})
