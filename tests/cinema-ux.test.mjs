import { test } from "node:test"
import assert from "node:assert/strict"
import { ComponentType, MessageFlags, MessageFlagsBitField } from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
const { prisma } = await import("../build/database/index.js")
const { handleCinemaInteraction } = await import("../build/discord/events/cinema/controls.js")
const { openConfirmation } = await import("../build/discord/features/cinema/ui/polls.js")
const { cinemaSelectionKey } = await import("../build/discord/features/cinema/selection.js")
const { reviewCinemaSuggestion, suggestCinemaMovie } = await import("../build/discord/features/cinema/suggestions.js")
const movie = {
  tmdbId: 1,
  title: "Filme",
  year: "2026",
  overview: "Sinopse",
  runtime: 90,
  posterUrl: null,
  trailerUrl: null,
}
const card = (payload) => payload.components[0].toJSON()
const cardText = (payload) =>
  payload.content ??
  card(payload)
    .components.flatMap((component) =>
      component.type === ComponentType.Section
        ? component.components.map((text) => text.content)
        : [component.content],
    )
    .filter(Boolean)
    .join("\n")
const controls = (payload) =>
  card(payload)
    .components.filter((component) => component.type === ComponentType.ActionRow)
    .flatMap((row) => row.components)

function interaction(id, user = "owner", admin = true, values = []) {
  const calls = []
  const i = {
    customId: id,
    user: { id: user, bot: false },
    guild: {
      id: "guild",
      channels: {
        fetch: async () => {
          throw Error("Nenhum acesso público esperado")
        },
      },
    },
    memberPermissions: { has: () => admin },
    message: { flags: new MessageFlagsBitField([MessageFlags.Ephemeral, MessageFlags.IsComponentsV2]) },
    values,
    isButton: () => values.length === 0,
    isStringSelectMenu: () => values.length > 0,
    isModalSubmit: () => false,
    isMessageComponent: () => true,
    deferUpdate: async () => {
      i.deferred = true
      calls.push("private-update")
    },
    deferReply: async () => {
      i.deferred = true
      calls.push("private-reply")
    },
    reply: async (payload) => calls.push(payload),
    editReply: async (payload) => calls.push(payload),
    showModal: async (modal) => calls.push(modal),
    calls,
  }
  return i
}

test("adição pela busca antiga e confirmação nova permanecem privadas, sem enviar cartaz no canal", async () => {
  const original = globalThis.fetch,
    token = process.env.TMDB_READ_ACCESS_TOKEN
  process.env.TMDB_READ_ACCESS_TOKEN = "test"
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ id: 1, title: "Filme", release_date: "2026-01-01", overview: "Sinopse" }),
  })
  prisma.cinemaSettings.findUnique = async () => ({ channelId: "channel" })
  prisma.cinemaMovie.findUnique = async () => null
  prisma.cinemaMovie.count = async () => 0
  prisma.cinemaMovie.upsert = async () => movie

  try {
    const legacy = interaction("cinema/add/owner", "owner", true, ["1"])
    legacy.message.flags = new MessageFlagsBitField(MessageFlags.Ephemeral)

    for (const i of [legacy, interaction("cinema/confirm/add/owner/1")]) {
      await handleCinemaInteraction(i)
      assert.equal(i.calls[0], i === legacy ? "private-reply" : "private-update")
      assert.match(cardText(i.calls.at(-1)), /Nada foi publicado/)
      assert.equal(i.calls.at(-1).flags, MessageFlags.IsComponentsV2)
      assert.deepEqual(
        controls(i.calls.at(-1)).map((component) => component.type),
        [ComponentType.StringSelect],
      )
    }
  } finally {
    globalThis.fetch = original
    if (token === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN
    else process.env.TMDB_READ_ACCESS_TOKEN = token
  }
})
test("membro pode abrir sugestão, mas não aceitar indicação nem manipular controles de outra pessoa", async () => {
  const suggestion = interaction("cinema/suggest", "member", false)
  await handleCinemaInteraction(suggestion)
  assert.equal(suggestion.calls[0].data.custom_id, "cinema/search/suggest/member")
  const oldError = console.error
  console.error = () => {}

  try {
    const forbidden = interaction("cinema/actions", "member", false, [
      "cinema/decision/member/suggestion/accept",
    ])
    await handleCinemaInteraction(forbidden)
    assert.match(cardText(forbidden.calls.at(-1)), /Somente a equipe autorizada/)
    const other = interaction("cinema/actions/poll", "member", true, ["cinema/manage/open/owner"])
    await handleCinemaInteraction(other)
    assert.match(other.calls.at(-1).content, /outra pessoa/)
    assert.ok(other.calls.at(-1).flags.includes("Ephemeral"))
  } finally {
    console.error = oldError
  }
})
test("preparar votação só gera prévia com resumo e impressão da seleção; não cria votação", async () => {
  const selection = [movie, { ...movie, tmdbId: 2, title: "Outro" }]
  prisma.nemuShopOrder.findFirst = async () => null
  prisma.cinemaMovie.findMany = async () => selection
  prisma.cinemaSettings.findUnique = async () => ({ channelId: "channel" })
  prisma.cinemaPoll.create = async () => {
    throw Error("Não deveria criar votação na prévia")
  }
  const when = new Date(Date.now() + 3 * 86400000)
  const session = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(when)
  const preview = await openConfirmation("guild", "owner", "60", session)
  assert.match(cardText(preview), /Filmes na votação/)
  const [confirmation] = controls(preview)
  const customId = confirmation.custom_id
  assert.equal(confirmation.type, ComponentType.Button)
  assert.ok(customId.length <= 100)
  assert.ok(customId.includes(cinemaSelectionKey(selection, { channelId: "channel" })))
  assert.notEqual(cinemaSelectionKey(selection), cinemaSelectionKey([...selection].reverse().slice(0, 1)))
  assert.equal(cinemaSelectionKey(selection), cinemaSelectionKey([...selection].reverse()))
  await assert.rejects(openConfirmation("guild", "owner", "abc", session))
})
test("aceitar sugestão inclui apenas no rascunho e preserva votações existentes; recusa não inclui", async () => {
  prisma.$transaction = async (run) => run(prisma)
  prisma.$queryRaw = async () => []
  const item = { id: "suggestion", guildId: "guild", userId: "member", ...movie, status: "PENDING" }
  prisma.cinemaSuggestion.findUnique = async () => item
  prisma.cinemaMovie.findUnique = async () => null
  prisma.cinemaMovie.count = async () => 0
  let saves = 0
  prisma.cinemaMovie.upsert = async () => {
    saves++
  }
  prisma.cinemaSuggestion.update = async ({ data }) => Object.assign(item, data)
  await reviewCinemaSuggestion("guild", "suggestion", "owner", true)
  assert.equal(item.status, "ACCEPTED")
  assert.equal(item.reviewedBy, "owner")
  assert.equal(saves, 1)
  await assert.rejects(reviewCinemaSuggestion("guild", "suggestion", "owner", true), /já foi analisada/)
  await assert.rejects(reviewCinemaSuggestion("other", "suggestion", "owner", false), /neste servidor/)
  item.status = "PENDING"
  await reviewCinemaSuggestion("guild", "suggestion", "owner", false)
  assert.equal(item.status, "REJECTED")
  assert.equal(saves, 1)
  item.status = "PENDING"
  prisma.cinemaMovie.count = async () => 10
  await assert.rejects(reviewCinemaSuggestion("guild", "suggestion", "owner", true), /dez filmes/)
  assert.equal(item.status, "PENDING")
})

test("indicações ficam pendentes, rejeitam duplicatas e respeitam limites da fila e do membro", async () => {
  const original = globalThis.fetch,
    token = process.env.TMDB_READ_ACCESS_TOKEN
  process.env.TMDB_READ_ACCESS_TOKEN = "test"
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ id: 1, title: "Filme", release_date: "2026-01-01" }),
  })
  prisma.$transaction = async (run) => run(prisma)
  prisma.$queryRaw = async () => []
  prisma.cinemaSettings.findUnique = async () => ({ channelId: "channel" })
  prisma.cinemaMovie.findUnique = async () => null
  let previous = null,
    perUser = 0,
    total = 0,
    saved
  prisma.cinemaSuggestion.findUnique = async () => previous
  prisma.cinemaSuggestion.count = async ({ where }) => (where.userId ? perUser : total)
  prisma.cinemaSuggestion.create = async ({ data }) => {
    saved = { ...data, status: "PENDING" }
    return saved
  }

  try {
    await suggestCinemaMovie("guild", "member", 1, " Gostei muito! ")
    assert.equal(saved.status, "PENDING")
    assert.equal(saved.userId, "member")
    assert.equal(saved.note, "Gostei muito!")
    previous = { status: "PENDING" }
    await assert.rejects(suggestCinemaMovie("guild", "member", 1, ""), /já está na fila/)
    previous = { status: "REJECTED" }
    await assert.rejects(suggestCinemaMovie("guild", "member", 1, ""), /já foi analisado/)
    previous = null
    perUser = 5
    await assert.rejects(suggestCinemaMovie("guild", "member", 1, ""), /cinco sugestões/)
    perUser = 0
    total = 50
    await assert.rejects(suggestCinemaMovie("guild", "member", 1, ""), /fila está cheia/)
  } finally {
    globalThis.fetch = original
    if (token === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN
    else process.env.TMDB_READ_ACCESS_TOKEN = token
  }
})

test("cargo de cinema abre o formulário e perde acesso ao controle quando removido", async (t) => {
  const { canManage } = await import("../build/discord/shared/commandAccess.js")
  t.mock.method(console, "error", () => {})
  const previous = process.env.CINEMA_ROLE_IDS
  process.env.CINEMA_ROLE_IDS = "123, 456"
  t.after(() => {
    if (previous === undefined) delete process.env.CINEMA_ROLE_IDS
    else process.env.CINEMA_ROLE_IDS = previous
  })
  const i = interaction("cinema/actions/poll", "member", false, ["cinema/manage/open/member"])
  i.member = { roles: ["456"] }
  assert.equal(canManage(i, "festivity"), false)
  assert.equal(canManage(i, "config"), false)
  await handleCinemaInteraction(i)
  assert.equal(i.calls.at(-1).data.custom_id, "cinema/open/member")
  i.member.roles = []
  await handleCinemaInteraction(i)
  assert.match(i.calls.at(-1).content, /Somente a equipe autorizada/)
})

test("painel oferece apenas as ações disponíveis para o estado da votação", async () => {
  const { cinemaPanel } = await import("../build/discord/features/cinema/ui/panel.js")
  prisma.cinemaSettings.findUnique = async () => ({ channelId: "canal" })
  prisma.cinemaSuggestion.count = async () => 0

  for (const [status, count, pending, actions] of [
    [null, 0, false, []],
    [null, 2, false, ["open"]],
    ["OPEN", 2, false, ["close", "cancel"]],
    ["TIE", 2, false, ["choose", "cancel"]],
    ["NO_VOTES", 0, false, ["choose", "cancel"]],
    ["CLOSED", 2, true, ["sync"]],
    ["CANCELLED", 2, false, ["open"]],
  ]) {
    prisma.cinemaMovie.count = async () => count
    prisma.cinemaPoll.findFirst = async () =>
      status && { status, sessionAt: new Date(), needsPublish: pending }
    const view = await cinemaPanel("guild", "owner")
    const menus = controls(view)
    assert.ok(menus.every((component) => component.type === ComponentType.StringSelect))
    const voteMenu = menus.find((menu) => menu.custom_id === "cinema/actions/poll")
    assert.deepEqual(
      voteMenu?.options.map((option) => option.value) ?? [],
      actions.map((action) => `cinema/manage/${action}/owner`),
    )
  }
})

test("indicações usam botões para paginação e para voltar ao painel", async () => {
  const { suggestionsView } = await import("../build/discord/features/cinema/ui/suggestions.js")
  prisma.cinemaSuggestion.findMany = async () => [{ ...movie, id: "suggestion" }]
  prisma.cinemaSuggestion.count = async () => 30
  const [selection, previous, next, back] = controls(await suggestionsView("guild", "owner", true, 1))
  assert.equal(selection.type, ComponentType.StringSelect)
  assert.deepEqual(
    selection.options.map((option) => option.value),
    ["suggestion"],
  )
  assert.ok([previous, next, back].every((component) => component.type === ComponentType.Button))
  assert.deepEqual(
    [previous, next, back].map((component) => component.custom_id),
    ["cinema/queue/owner/0", "cinema/queue/owner/2", "cinema/manage/status/owner"],
  )
})

test("busca por #ID vai direto à prévia e títulos numéricos continuam pesquisáveis", async (t) => {
  const { cinemaSearchView } = await import("../build/discord/features/cinema/ui/search.js")
  const previous = process.env.TMDB_READ_ACCESS_TOKEN
  process.env.TMDB_READ_ACCESS_TOKEN = "test"
  t.after(() => {
    if (previous === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN
    else process.env.TMDB_READ_ACCESS_TOKEN = previous
  })
  const requests = []
  t.mock.method(globalThis, "fetch", async (url) => {
    requests.push(url.pathname)
    const item = { id: 157336, title: "Interestelar", poster_path: "/interestelar.jpg" }
    return Response.json(url.pathname.includes("/search/") ? { results: [item] } : item)
  })
  const preview = await cinemaSearchView("#157336", "add", "owner")
  assert.equal(controls(preview)[0].custom_id, "cinema/confirm/add/owner/157336")
  assert.match(card(preview).components[0].accessory.media.url, /interestelar\.jpg$/)
  await cinemaSearchView("1917", "add", "owner")
  assert.deepEqual(requests, ["/3/movie/157336", "/3/search/movie"])
})

test("lote aceita títulos e IDs, adiciona até o limite e confirma a remoção da seleção", async (t) => {
  const original = process.env.TMDB_READ_ACCESS_TOKEN
  process.env.TMDB_READ_ACCESS_TOKEN = "test"
  t.after(() => {
    if (original === undefined) delete process.env.TMDB_READ_ACCESS_TOKEN
    else process.env.TMDB_READ_ACCESS_TOKEN = original
  })
  t.mock.method(console, "error", () => {})
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.pathname.includes("/search/"))
      return Response.json({ results: [{ id: 1, title: "Filme A", release_date: "2026-01-01" }] })
    const id = Number(url.pathname.split("/").at(-1))
    return Response.json({ id, title: `Filme ${id}`, release_date: "2026-01-01" })
  })
  prisma.cinemaSettings.findUnique = async () => ({ channelId: "channel" })
  prisma.$transaction = async (run) => run(prisma)
  prisma.$queryRaw = async () => []
  let selection = []
  prisma.cinemaMovie.findMany = async ({ where }) =>
    selection.filter(
      (movie) =>
        movie.guildId === where.guildId && (!where.tmdbId?.in || where.tmdbId.in.includes(movie.tmdbId)),
    )
  const create = t.mock.fn(async ({ data }) => {
    selection.push(...data)
    return { count: data.length }
  })
  prisma.cinemaMovie.createMany = create
  const remove = t.mock.fn(async ({ where }) => {
    const previous = selection.length
    selection = selection.filter(
      (movie) => movie.guildId !== where.guildId || !where.tmdbId.in.includes(movie.tmdbId),
    )
    return { count: previous - selection.length }
  })
  prisma.cinemaMovie.deleteMany = remove
  prisma.cinemaPoll.deleteMany = async () => assert.fail("Remoção da seleção não afeta votos.")
  await handleCinemaInteraction(
    interaction("cinema/actions", "owner", true, ["cinema/manage/batch-search/owner"]),
  )
  const form = interaction("cinema/batch-search/owner")
  form.isModalSubmit = () => true
  form.isButton = () => false
  form.isMessageComponent = () => false
  form.fields = { getTextInputValue: () => "Filme A\n#2" }
  await handleCinemaInteraction(form)
  const [searchMenu] = controls(form.calls.at(-1))
  assert.deepEqual(
    searchMenu.options.map((option) => option.value),
    ["1", "2"],
  )
  assert.equal(searchMenu.max_values, 2)
  assert.equal(create.mock.callCount(), 0)

  const add = interaction(searchMenu.custom_id, "owner", true, ["1", "2"])
  await handleCinemaInteraction(add)
  assert.equal(create.mock.callCount(), 1)
  assert.deepEqual(
    selection.map((movie) => movie.tmdbId),
    [1, 2],
  )
  await handleCinemaInteraction(interaction(searchMenu.custom_id, "owner", true, ["1", "2"]))
  assert.equal(create.mock.callCount(), 1)
  selection.push(
    ...Array.from({ length: 8 }, (_, index) => ({ ...movie, tmdbId: index + 3, guildId: "guild" })),
  )
  const over = interaction(searchMenu.custom_id, "owner", true, ["11", "12"])
  await handleCinemaInteraction(over)
  assert.match(cardText(over.calls.at(-1)), /limite de 10/)
  assert.equal(create.mock.callCount(), 1)

  const picker = interaction("cinema/actions", "owner", true, ["cinema/manage/batch-remove/owner"])
  await handleCinemaInteraction(picker)
  const [removeMenu] = controls(picker.calls.at(-1))
  const preview = interaction(removeMenu.custom_id, "owner", true, ["1", "2"])
  await handleCinemaInteraction(preview)
  assert.equal(remove.mock.callCount(), 0)
  const [confirm] = controls(preview.calls.at(-1))
  await handleCinemaInteraction(interaction(confirm.custom_id, "other"))
  assert.equal(remove.mock.callCount(), 0)
  await handleCinemaInteraction(interaction(confirm.custom_id))
  assert.deepEqual(remove.mock.calls[0].arguments[0].where, { guildId: "guild", tmdbId: { in: [1, 2] } })
  assert.equal(selection.length, 8)
})
