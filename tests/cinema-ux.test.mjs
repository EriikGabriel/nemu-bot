import { test } from 'node:test'
import assert from 'node:assert/strict'
process.env.DATABASE_URL ||= 'postgresql://test:test@localhost/test'
const {prisma} = await import('../build/database/index.js')
const {handleCinemaInteraction} = await import('../build/discord/events/cinema/controls.js')
const {openConfirmation} = await import('../build/discord/services/cinemaUI.js')
const {cinemaSelectionKey,reviewCinemaSuggestion,suggestCinemaMovie} = await import('../build/discord/services/cinema.js')
const movie = {tmdbId:1,title:'Filme',year:'2026',overview:'Sinopse',runtime:90,posterUrl:null,trailerUrl:null}
function interaction(id, user='owner', admin=true, values=[]) {
 const calls=[]
 const i={customId:id,user:{id:user,bot:false},guild:{id:'guild',channels:{fetch:async()=>{throw Error('Nenhum acesso público esperado')}}},
 memberPermissions:{has:()=>admin},message:{flags:{has:()=>true}},values,
 isButton:()=>values.length===0,isStringSelectMenu:()=>values.length>0,isModalSubmit:()=>false,isMessageComponent:()=>true,
 deferUpdate:async()=>{i.deferred=true;calls.push('private-update')},deferReply:async()=>{i.deferred=true;calls.push('private-reply')},
 reply:async payload=>calls.push(payload),editReply:async payload=>calls.push(payload),showModal:async modal=>calls.push(modal),calls}
 return i
}
test('adição pela busca antiga e confirmação nova permanecem privadas, sem enviar cartaz no canal',async()=>{
 const original=globalThis.fetch,token=process.env.TMDB_READ_ACCESS_TOKEN
 process.env.TMDB_READ_ACCESS_TOKEN='test'
 globalThis.fetch=async()=>({ok:true,json:async()=>({id:1,title:'Filme',release_date:'2026-01-01',overview:'Sinopse'})})
 prisma.cinemaSettings.findUnique=async()=>({channelId:'channel'})
 prisma.cinemaMovie.findUnique=async()=>null
 prisma.cinemaMovie.count=async()=>0
 prisma.cinemaMovie.upsert=async()=>movie
 try {
  for(const i of [interaction('cinema/add/owner','owner',true,['1']),interaction('cinema/confirm/add/owner/1')]){
   await handleCinemaInteraction(i)
   assert.equal(i.calls[0],'private-update')
   assert.match(i.calls.at(-1).content,/Nada foi publicado/)
   assert.equal(i.calls.at(-1).embeds.length,1)
  }
 } finally {globalThis.fetch=original;if(token===undefined)delete process.env.TMDB_READ_ACCESS_TOKEN;else process.env.TMDB_READ_ACCESS_TOKEN=token}
})
test('membro pode abrir sugestão, mas não aceitar indicação nem manipular controles de outra pessoa',async()=>{
 const suggestion=interaction('cinema/suggest','member',false)
 await handleCinemaInteraction(suggestion)
 assert.equal(suggestion.calls[0].data.custom_id,'cinema/search/suggest/member')
 const oldError=console.error;console.error=()=>{}
 try {
  const forbidden=interaction('cinema/decision/member/suggestion/accept','member',false)
  await handleCinemaInteraction(forbidden)
  assert.match(forbidden.calls.at(-1).content,/Somente a equipe autorizada/)
  const other=interaction('cinema/manage/open/owner','member',true)
  await handleCinemaInteraction(other)
  assert.match(other.calls.at(-1).content,/outra pessoa/)
  assert.ok(other.calls.at(-1).flags.includes('Ephemeral'))
 } finally {console.error=oldError}
})
test('preparar votação só gera prévia com resumo e impressão da seleção; não cria votação',async()=>{
 const selection=[movie,{...movie,tmdbId:2,title:'Outro'}]
 prisma.cinemaMovie.findMany=async()=>selection
 prisma.cinemaSettings.findUnique=async()=>({channelId:'channel'})
 prisma.cinemaPoll.create=async()=>{throw Error('Não deveria criar votação na prévia')}
 const when=new Date(Date.now()+3*86400000)
 const session=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(when)
 const preview=await openConfirmation('guild','owner','60',session)
 assert.match(preview.content,/Filmes na votação/)
 const customId=preview.components[0].components[0].data.custom_id
 assert.ok(customId.length<=100)
 assert.ok(customId.includes(cinemaSelectionKey(selection,{channelId:"channel"})))
 assert.notEqual(cinemaSelectionKey(selection),cinemaSelectionKey([...selection].reverse().slice(0,1)))
 assert.equal(cinemaSelectionKey(selection),cinemaSelectionKey([...selection].reverse()))
 await assert.rejects(openConfirmation('guild','owner','abc',session))
})
test('aceitar sugestão inclui apenas no rascunho e preserva votações existentes; recusa não inclui',async()=>{
 prisma.$transaction=async run=>run(prisma)
 prisma.$queryRaw=async()=>[]
 const item={id:'suggestion',guildId:'guild',userId:'member',...movie,status:'PENDING'}
 prisma.cinemaSuggestion.findUnique=async()=>item
 prisma.cinemaMovie.findUnique=async()=>null
 prisma.cinemaMovie.count=async()=>0
 let saves=0
 prisma.cinemaMovie.upsert=async()=>{saves++}
 prisma.cinemaSuggestion.update=async({data})=>Object.assign(item,data)
 await reviewCinemaSuggestion('guild','suggestion','owner',true)
 assert.equal(item.status,'ACCEPTED');assert.equal(item.reviewedBy,'owner');assert.equal(saves,1)
 await assert.rejects(reviewCinemaSuggestion('guild','suggestion','owner',true),/já foi analisada/)
 await assert.rejects(reviewCinemaSuggestion('other','suggestion','owner',false),/neste servidor/)
 item.status='PENDING'
 await reviewCinemaSuggestion('guild','suggestion','owner',false)
 assert.equal(item.status,'REJECTED');assert.equal(saves,1)
 item.status='PENDING';prisma.cinemaMovie.count=async()=>10
 await assert.rejects(reviewCinemaSuggestion('guild','suggestion','owner',true),/dez filmes/)
 assert.equal(item.status,'PENDING')
})

test('indicações ficam pendentes, rejeitam duplicatas e respeitam limites da fila e do membro',async()=>{
 const original=globalThis.fetch, token=process.env.TMDB_READ_ACCESS_TOKEN
 process.env.TMDB_READ_ACCESS_TOKEN='test'
 globalThis.fetch=async()=>({ok:true,json:async()=>({id:1,title:'Filme',release_date:'2026-01-01'})})
 prisma.$transaction=async run=>run(prisma)
 prisma.$queryRaw=async()=>[]
 prisma.cinemaSettings.findUnique=async()=>({channelId:'channel'})
 prisma.cinemaMovie.findUnique=async()=>null
 let previous=null, perUser=0, total=0, saved
 prisma.cinemaSuggestion.findUnique=async()=>previous
 prisma.cinemaSuggestion.count=async({where})=>where.userId?perUser:total
 prisma.cinemaSuggestion.create=async({data})=>{saved={...data,status:'PENDING'};return saved}
 try {
  await suggestCinemaMovie('guild','member',1,' Gostei muito! ')
  assert.equal(saved.status,'PENDING');assert.equal(saved.userId,'member');assert.equal(saved.note,'Gostei muito!')
  previous={status:'PENDING'}
  await assert.rejects(suggestCinemaMovie('guild','member',1,''),/já está na fila/)
  previous={status:'REJECTED'}
  await assert.rejects(suggestCinemaMovie('guild','member',1,''),/já foi analisado/)
  previous=null;perUser=5
  await assert.rejects(suggestCinemaMovie('guild','member',1,''),/cinco sugestões/)
  perUser=0;total=50
  await assert.rejects(suggestCinemaMovie('guild','member',1,''),/fila está cheia/)
 }finally{globalThis.fetch=original;if(token===undefined)delete process.env.TMDB_READ_ACCESS_TOKEN;else process.env.TMDB_READ_ACCESS_TOKEN=token}
})

test('cargo de cinema abre o formulário e perde acesso ao controle quando removido', async t => {
 const {canManage} = await import('../build/discord/services/commandAccess.js')
 t.mock.method(console, 'error', () => {})
 const previous = process.env.CINEMA_ROLE_IDS
 process.env.CINEMA_ROLE_IDS = '123, 456'
 t.after(() => { if (previous === undefined) delete process.env.CINEMA_ROLE_IDS; else process.env.CINEMA_ROLE_IDS = previous })
 const i = interaction('cinema/manage/open/member', 'member', false)
 i.member = {roles: ['456']}
 assert.equal(canManage(i, 'festivity'), false)
 assert.equal(canManage(i, 'config'), false)
 await handleCinemaInteraction(i)
 assert.equal(i.calls.at(-1).data.custom_id, 'cinema/open/member')
 i.member.roles = []
 await handleCinemaInteraction(i)
 assert.match(i.calls.at(-1).content, /Somente a equipe autorizada/)
})

test('painel oferece apenas as ações disponíveis para o estado da votação', async () => {
  const {cinemaPanel} = await import('../build/discord/services/cinemaUI.js')
  prisma.cinemaSettings.findUnique = async () => ({channelId:'canal'})
  prisma.cinemaSuggestion.count = async () => 0
  for (const [status, count, pending, actions] of [
    [null, 0, false, []], [null, 2, false, ['open']],
    ['OPEN', 2, false, ['close','cancel']], ['TIE', 2, false, ['choose','cancel']],
    ['NO_VOTES', 0, false, ['choose','cancel']], ['CLOSED', 2, true, ['sync']],
    ['CANCELLED', 2, false, ['open']],
  ]) {
    prisma.cinemaMovie.count = async () => count
    prisma.cinemaPoll.findFirst = async () => status && ({status, sessionAt:new Date(), needsPublish:pending})
    const view = await cinemaPanel('guild','owner')
    const ids = view.components.flatMap(row => row.toJSON().components.map(component => component.custom_id))
    assert.deepEqual(ids.slice(3), actions.map(action => `cinema/manage/${action}/owner`))
  }
})

test('busca por #ID vai direto à prévia e títulos numéricos continuam pesquisáveis', async t => {
  const {cinemaSearchView} = await import('../build/discord/services/cinemaUI.js')
  const previous = process.env.TMDB_READ_ACCESS_TOKEN
  process.env.TMDB_READ_ACCESS_TOKEN = 'test'
  t.after(() => { if (previous === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN; else process.env.TMDB_READ_ACCESS_TOKEN = previous })
  const requests = []
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url.pathname)
    const item = {id:157336,title:'Interestelar'}
    return Response.json(url.pathname.includes('/search/') ? {results:[item]} : item)
  })
  const preview = await cinemaSearchView('#157336','add','owner')
  assert.equal(preview.components[0].components[0].data.custom_id,'cinema/confirm/add/owner/157336')
  await cinemaSearchView('1917','add','owner')
  assert.deepEqual(requests,['/3/movie/157336','/3/search/movie'])
})
