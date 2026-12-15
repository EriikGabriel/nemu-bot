import {test} from 'node:test'
import assert from 'node:assert/strict'
process.env.DATABASE_URL ||= 'postgresql://test:test@localhost/test'
const {parseAnnualDate:date, includesDay, overlaps, annualDay, formatAnnualDate} = await import('../build/discord/services/festivityCalendar.js')
const {syncFestivity} = await import('../build/discord/services/festivity.js')
const {prisma} = await import('../build/database/index.js')
test('annual dates validate including leap day and inclusive year-crossing periods',()=>{
 assert.equal(formatAnnualDate(date('29/02')),'29/02')
 for(const value of ['31/02','00/12','01/13','1/2','31/04']) assert.throws(()=>date(value))
 assert.ok(includesDay(date('20/12'),date('05/01'),date('01/01')))
 assert.ok(includesDay(date('20/12'),date('05/01'),date('05/01')))
 assert.ok(!includesDay(date('20/12'),date('05/01'),date('06/01')))
 assert.ok(overlaps({startDay:date('20/12'),endDay:date('05/01')},{startDay:date('01/01'),endDay:date('10/01')}))
 assert.ok(!overlaps({startDay:date('20/12'),endDay:date('05/01')},{startDay:date('06/01'),endDay:date('10/01')}))
})
test('São Paulo midnight selects the new day',()=>{
 assert.equal(annualDay(new Date('2026-12-25T02:59:59Z')),date('24/12'))
 assert.equal(annualDay(new Date('2026-12-25T03:00:00Z')),date('25/12'))
})
test('calendar and preview restore after restart; unchanged target does not read images or call edit',async()=>{
 const state={defaultKey:'default-hash',defaultName:'Servidor',defaultImage:'base',previewImage:null,previewUntil:null,appliedKey:null,appliedIcon:null}
 const item={id:'xmas',name:'Natal',serverName:'Servidor 🎄',startDay:date('25/12'),endDay:date('25/12'),updatedAt:new Date(0),image:'christmas'}
 let reads=0, calls=[]
 prisma.festivitySettings.findUnique=async()=>state
 prisma.festivitySettings.findUniqueOrThrow=async()=>{reads++;return state}
 prisma.festivitySettings.update=async({data})=>Object.assign(state,data)
 prisma.festivity.findMany=async()=>[item]
 prisma.festivity.findUniqueOrThrow=async()=>item
 const guild={id:'guild',icon:'original',name:'Servidor',fetch:async()=>guild,members:{fetchMe:async()=>({permissions:{has:()=>true}})},edit:async({icon,name})=>{if(icon){calls.push(icon);guild.icon=`hash:${icon}`}if(name)guild.name=name;return guild}}
 await syncFestivity(guild,new Date('2026-12-25T03:00:00Z'));assert.equal(calls.at(-1),'christmas');assert.equal(guild.name,'Servidor 🎄')
 await syncFestivity(guild,new Date('2026-12-25T04:00:00Z'));assert.equal(calls.length,1);assert.equal(reads,1)
 await syncFestivity(guild,new Date('2026-12-26T03:00:00Z'));assert.equal(calls.at(-1),'base');assert.equal(guild.name,'Servidor')
 Object.assign(state,{previewImage:'test',previewName:'Servidor 🎃',previewUntil:new Date('2026-12-26T04:00:00Z')})
 await syncFestivity(guild,new Date('2026-12-26T03:59:00Z'));assert.equal(calls.at(-1),'test');assert.equal(guild.name,'Servidor 🎃')
 await syncFestivity(guild,new Date('2026-12-26T04:01:00Z'));assert.equal(calls.at(-1),'base');assert.equal(guild.name,'Servidor');assert.equal(state.previewImage,null)
 guild.members.fetchMe=async()=>({permissions:{has:()=>false}})
 await assert.rejects(syncFestivity(guild,new Date()),/Gerenciar servidor/)
})

test('converte WebP do CDN em PNG para o ícone mesmo com extensão diferente', async () => {
  const { default: sharp } = await import('sharp')
  const { readIcon } = await import('../build/discord/services/festivity.js')
  const webp = await sharp({
    create: { width: 32, height: 32, channels: 4, background: '#ff000080' },
  }).webp().toBuffer()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(webp)
  try {
    const data = await readIcon('https://media.discordapp.net/attachments/1/2/icon.jpg')
    assert.match(data, /^data:image\/png;base64,/)
    const png = Buffer.from(data.split(',')[1], 'base64')
    const metadata = await sharp(png).metadata()
    assert.equal(metadata.format, 'png')
    assert.equal(metadata.hasAlpha, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('calendário pagina 30 festividades e a prévia só altera o servidor após aplicar o teste', async () => {
  const { calendarPanel } = await import('../build/discord/services/festivityUI.js')
  const { handleFestivityInteraction } = await import('../build/discord/events/festivity/controls.js')
  const items = Array.from({length:30}, (_, i) => ({
    id:String(i), name:'Festa ' + i, startDay:date('01/01'), endDay:date('01/01'),
    image:'data:image/png;base64,YQ==', serverName:null,
  }))
  const state = {defaultKey:'base', defaultName:null, previewUntil:null, appliedKey:null}
  prisma.festivity.findMany = async () => items
  prisma.festivity.findFirst = async ({where}) => items.find(item => where.guildId === 'guild' && item.id === where.id)
  prisma.festivitySettings.findUnique = async () => state
  prisma.festivitySettings.findUniqueOrThrow = async () => state
  prisma.festivitySettings.update = async ({data}) => Object.assign(state,data)
  const page = await calendarPanel('guild','user',1)
  const options = page.components[0].toJSON().components[0].options
  assert.equal(options.length,15)
  assert.equal(options.at(-1).value,'29')
  let edits = 0, reply
  const guild = { id:'guild', members:{fetchMe:async()=>({permissions:{has:()=>true}})},
    fetch:async()=>guild, edit:async()=>{edits++;return guild} }
  const interaction = {guild, user:{id:'user'}, memberPermissions:{has:()=>true}, customId:'festivity/user/select',
    values:['29'], isStringSelectMenu:()=>true,isButton:()=>false,isModalSubmit:()=>false,
    deferUpdate:async()=>{},editReply:async value=>{reply=value},reply:async value=>{reply=value} }
  await handleFestivityInteraction(interaction)
  assert.equal(reply.embeds[0].data.title,'Festa 29')
  assert.equal(edits,0)
  interaction.customId = 'festivity/user/test/29'
  interaction.isButton = () => true
  interaction.isStringSelectMenu = () => false
  interaction.memberPermissions.has = () => false
  await handleFestivityInteraction(interaction)
  assert.equal(edits,0)
  assert.ok(reply.flags.includes('Ephemeral'))
  interaction.memberPermissions.has = () => true
  await handleFestivityInteraction(interaction)
  assert.equal(edits,1)
  assert.match(reply.content,/2 min/)
})
