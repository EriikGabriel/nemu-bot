import { test } from "node:test"
import assert from "node:assert/strict"
import { ComponentType, MessageFlags, MessageFlagsBitField } from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
const {
  parseAnnualDate: date,
  includesDay,
  overlaps,
  annualDay,
  formatAnnualDate,
} = await import("../build/discord/features/festivity/festivityCalendar.js")
const { syncFestivity } = await import("../build/discord/features/festivity/festivity.js")
const { prisma } = await import("../build/database/index.js")
test("annual dates validate including leap day and inclusive year-crossing periods", () => {
  assert.equal(formatAnnualDate(date("29/02")), "29/02")
  for (const value of ["31/02", "00/12", "01/13", "1/2", "31/04"]) assert.throws(() => date(value))
  assert.ok(includesDay(date("20/12"), date("05/01"), date("01/01")))
  assert.ok(includesDay(date("20/12"), date("05/01"), date("05/01")))
  assert.ok(!includesDay(date("20/12"), date("05/01"), date("06/01")))
  assert.ok(
    overlaps(
      { startDay: date("20/12"), endDay: date("05/01") },
      { startDay: date("01/01"), endDay: date("10/01") },
    ),
  )
  assert.ok(
    !overlaps(
      { startDay: date("20/12"), endDay: date("05/01") },
      { startDay: date("06/01"), endDay: date("10/01") },
    ),
  )
})
test("São Paulo midnight selects the new day", () => {
  assert.equal(annualDay(new Date("2026-12-25T02:59:59Z")), date("24/12"))
  assert.equal(annualDay(new Date("2026-12-25T03:00:00Z")), date("25/12"))
})
test("calendar and preview restore after restart; unchanged target does not read images or call edit", async () => {
  const state = {
    defaultKey: "default-hash",
    defaultName: "Servidor",
    defaultImage: "base",
    previewImage: null,
    previewUntil: null,
    appliedKey: null,
    appliedIcon: null,
  }
  const item = {
    id: "xmas",
    name: "Natal",
    serverName: "Servidor 🎄",
    startDay: date("25/12"),
    endDay: date("25/12"),
    updatedAt: new Date(0),
    image: "christmas",
  }
  let reads = 0,
    calls = []
  prisma.festivitySettings.findUnique = async () => state
  prisma.festivitySettings.findUniqueOrThrow = async () => {
    reads++
    return state
  }
  prisma.festivitySettings.update = async ({ data }) => Object.assign(state, data)
  prisma.festivity.findMany = async () => [item]
  prisma.festivity.findUniqueOrThrow = async () => {
    reads++
    return item
  }
  const guild = {
    id: "guild",
    icon: "original",
    name: "Servidor",
    fetch: async () => guild,
    members: { fetchMe: async () => ({ permissions: { has: () => true } }) },
    edit: async ({ icon, name }) => {
      if (icon) {
        calls.push(icon)
        guild.icon = `hash:${icon}`
      }

      if (name) guild.name = name
      return guild
    },
  }
  await syncFestivity(guild, new Date("2026-12-25T03:00:00Z"))
  assert.equal(calls.at(-1), "christmas")
  assert.equal(guild.name, "Servidor 🎄")
  await syncFestivity(guild, new Date("2026-12-25T04:00:00Z"))
  assert.equal(calls.length, 1)
  assert.equal(reads, 1)
  await syncFestivity(guild, new Date("2026-12-26T03:00:00Z"))
  assert.equal(calls.at(-1), "base")
  assert.equal(guild.name, "Servidor")
  Object.assign(state, {
    previewImage: "test",
    previewName: "Servidor 🎃",
    previewUntil: new Date("2026-12-26T04:00:00Z"),
  })
  await syncFestivity(guild, new Date("2026-12-26T03:59:00Z"))
  assert.equal(calls.at(-1), "test")
  assert.equal(guild.name, "Servidor 🎃")
  await syncFestivity(guild, new Date("2026-12-26T04:01:00Z"))
  assert.equal(calls.at(-1), "base")
  assert.equal(guild.name, "Servidor")
  assert.equal(state.previewImage, null)
  guild.members.fetchMe = async () => ({ permissions: { has: () => false } })
  await assert.rejects(syncFestivity(guild, new Date()), /Gerenciar servidor/)
})

test("converte WebP do CDN em PNG para o ícone mesmo com extensão diferente", async () => {
  const { default: sharp } = await import("sharp")
  const { readIcon } = await import("../build/discord/features/festivity/festivity.js")
  const webp = await sharp({
    create: { width: 32, height: 32, channels: 4, background: "#ff000080" },
  })
    .webp()
    .toBuffer()
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response(webp)

  try {
    const data = await readIcon("https://media.discordapp.net/attachments/1/2/icon.jpg")
    assert.match(data, /^data:image\/png;base64,/)
    const png = Buffer.from(data.split(",")[1], "base64")
    const metadata = await sharp(png).metadata()
    assert.equal(metadata.format, "png")
    assert.equal(metadata.hasAlpha, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test("calendário pagina 30 festividades e a prévia só altera o servidor após aplicar o teste", async () => {
  const { calendarPanel } = await import("../build/discord/features/festivity/festivityUI.js")
  const { handleFestivityInteraction } = await import("../build/discord/events/festivity/controls.js")
  const items = Array.from({ length: 30 }, (_, i) => ({
    id: String(i),
    name: "Festa " + i,
    startDay: date("01/01"),
    endDay: date("01/01"),
    image: i === 28 ? "data:image/jpeg;base64,Yg==" : "data:image/png;base64,YQ==",
    serverName: null,
  }))
  const state = { defaultKey: "base", defaultName: null, previewUntil: null, appliedKey: null }
  prisma.festivity.findMany = async () => items
  prisma.festivity.findFirst = async ({ where }) =>
    items.find((item) => where.guildId === "guild" && item.id === where.id)
  prisma.festivitySettings.findUnique = async () => state
  prisma.festivitySettings.findUniqueOrThrow = async () => state
  prisma.festivitySettings.update = async ({ data }) => Object.assign(state, data)
  prisma.festivitySettings.upsert = async ({ update }) => Object.assign(state, update)
  const children = (payload) => payload.components[0].toJSON().components
  const controls = (payload) =>
    children(payload)
      .filter((component) => component.type === ComponentType.ActionRow)
      .flatMap((row) => row.components)
  const page = await calendarPanel("guild", "user", 1)
  const [festivities, calendarActions, previousPage] = controls(page)
  const options = festivities.options
  assert.equal(options.length, 15)
  assert.equal(options.at(-1).value, "29")
  assert.deepEqual(
    calendarActions.options.map((option) => option.value),
    [
      "festivity/user/create",
      "festivity/user/edit-list/1",
      "festivity/user/remove-list/1",
      "festivity/user/sync",
      "festivity/user/remove-default",
    ],
  )
  assert.equal(previousPage.type, ComponentType.Button)
  assert.equal(previousPage.custom_id, "festivity/user/page/0")
  let edits = 0,
    reply,
    acknowledgment
  const guild = {
    id: "guild",
    members: { fetchMe: async () => ({ permissions: { has: () => true } }) },
    fetch: async () => guild,
    edit: async () => {
      edits++
      return guild
    },
  }
  const interaction = {
    guild,
    user: { id: "user" },
    memberPermissions: { has: () => true },
    customId: "festivity/user/select",
    message: { flags: new MessageFlagsBitField(MessageFlags.Ephemeral) },
    values: ["29"],
    isStringSelectMenu: () => true,
    isButton: () => false,
    isModalSubmit: () => false,
    deferUpdate: async () => {
      acknowledgment = "update"
    },
    deferReply: async () => {
      acknowledgment = "reply"
    },
    editReply: async (value) => {
      reply = value
    },
    reply: async (value) => {
      reply = value
    },
  }
  await handleFestivityInteraction(interaction)
  assert.equal(acknowledgment, "reply")
  assert.equal(reply.flags, MessageFlags.IsComponentsV2)
  assert.match(children(reply)[0].components[0].content, /Festa 29/)
  assert.equal(children(reply)[0].accessory.media.url, "attachment://icon.png")
  assert.equal(reply.files[0].name, "icon.png")
  const [previewMenu, back] = controls(reply)
  const previewOptions = previewMenu.options
  assert.deepEqual(
    previewOptions.map((option) => option.value),
    [
      "festivity/user/test/29",
      "festivity/user/duration/29",
      "festivity/user/edit/29",
      "festivity/user/remove/29",
    ],
  )
  assert.equal(back.custom_id, "festivity/user/page/0")
  assert.equal(back.type, ComponentType.Button)
  assert.equal(edits, 0)
  interaction.message.flags.add(MessageFlags.IsComponentsV2)
  interaction.values = ["28"]
  await handleFestivityInteraction(interaction)
  assert.equal(acknowledgment, "update")
  assert.match(children(reply)[0].components[0].content, /Festa 28/)
  assert.equal(children(reply)[0].accessory.media.url, "attachment://icon.jpg")
  assert.equal(reply.files[0].name, "icon.jpg")
  assert.deepEqual(reply.attachments, [])

  interaction.customId = "festivity/user/actions"
  interaction.values = ["festivity/user/remove/29"]
  prisma.festivity.deleteMany = async () => assert.fail("A seleção deve abrir a confirmação.")
  await handleFestivityInteraction(interaction)
  assert.equal(acknowledgment, "update")
  assert.deepEqual(reply.attachments, [])
  assert.equal(reply.files, undefined)
  assert.deepEqual(
    controls(reply)
      .filter((component) => component.type === ComponentType.Button)
      .map((button) => button.custom_id),
    ["festivity/user/preview/29", "festivity/user/delete/29"],
  )
  assert.equal(edits, 0)

  interaction.values = ["festivity/user/duration/29"]
  interaction.showModal = async (modal) => {
    reply = modal.toJSON()
  }
  await handleFestivityInteraction(interaction)
  assert.equal(reply.custom_id, "festivity/user/apply/29")
  assert.equal(edits, 0)

  interaction.values = ["festivity/user/test/29"]
  interaction.memberPermissions.has = () => false
  await handleFestivityInteraction(interaction)
  assert.equal(edits, 0)
  assert.ok(reply.flags.includes("Ephemeral"))
  interaction.memberPermissions.has = () => true
  await handleFestivityInteraction(interaction)
  assert.equal(edits, 1)
  assert.match(children(reply)[0].content, /2 min/)
})

test("calendário abre edição preenchida, mantém o ícone e exige confirmação para remover", async (t) => {
  const { handleFestivityInteraction } = await import("../build/discord/events/festivity/controls.js")
  t.mock.method(console, "error", () => {})
  const original = {
    id: "fest",
    name: "Natal",
    serverName: "Nome de Natal",
    startDay: date("24/12"),
    endDay: date("25/12"),
    updatedAt: new Date(0),
    image: "data:image/png;base64,YQ==",
  }
  const settings = {
    defaultKey: "base",
    defaultName: "Servidor",
    appliedKey: "default:base",
    appliedIcon: "same",
  }
  const update = t.mock.fn(async ({ data }) => Object.assign({}, original, data))
  const remove = t.mock.fn(async () => ({ count: 1 }))
  prisma.festivity.findMany = async () => [original]
  prisma.festivity.findFirst = async ({ where }) =>
    where.guildId === "guild" && where.id === original.id ? original : null
  prisma.festivity.update = update
  prisma.festivity.deleteMany = remove
  prisma.festivitySettings.findUnique = async () => settings
  prisma.festivitySettings.upsert = async ({ update }) => Object.assign(settings, update)
  const guild = {
    id: "guild",
    icon: "same",
    name: "Servidor",
    members: { fetchMe: async () => ({ permissions: { has: () => true } }) },
    fetch: async () => guild,
  }
  let reply
  function interaction(customId, values = [], fields) {
    return {
      customId,
      values,
      guild,
      user: { id: "owner" },
      memberPermissions: { has: () => true },
      fields,
      message: { flags: new MessageFlagsBitField([MessageFlags.Ephemeral, MessageFlags.IsComponentsV2]) },
      isButton: () => !values.length && !fields,
      isStringSelectMenu: () => values.length > 0,
      isModalSubmit: () => !!fields,
      deferUpdate: async () => {},
      deferReply: async () => {},
      showModal: async (modal) => {
        reply = modal.toJSON()
      },
      editReply: async (payload) => {
        reply = payload
      },
      reply: async (payload) => {
        reply = payload
      },
    }
  }
  await handleFestivityInteraction(interaction("festivity/owner/actions", ["festivity/owner/edit-list/0"]))
  let row = reply.components[0].toJSON().components.find((item) => item.type === ComponentType.ActionRow)
  assert.equal(row.components[0].custom_id, "festivity/owner/edit-select")
  await handleFestivityInteraction(interaction("festivity/owner/edit-select", ["fest"]))
  const modal = reply
  assert.equal(modal.custom_id, "festivity/owner/save-edit/fest")
  assert.deepEqual(
    modal.components.map((row) => row.components[0].value),
    ["Natal", "24/12", "25/12", "Nome de Natal", undefined],
  )

  const fields = { name: "Natal em família", start: "24/12", end: "26/12", server_name: "", image_url: "" }
  await handleFestivityInteraction(
    interaction(modal.custom_id, [], { getTextInputValue: (key) => fields[key] }),
  )
  assert.deepEqual(update.mock.calls[0].arguments[0], {
    where: { id: "fest", guildId: "guild" },
    data: {
      name: "Natal em família",
      startDay: date("24/12"),
      endDay: date("26/12"),
      serverName: null,
      image: undefined,
    },
  })

  await handleFestivityInteraction(interaction("festivity/owner/actions", ["festivity/owner/remove-list/0"]))
  row = reply.components[0].toJSON().components.find((item) => item.type === ComponentType.ActionRow)
  assert.equal(row.components[0].custom_id, "festivity/owner/remove-select")
  await handleFestivityInteraction(interaction("festivity/owner/remove-select", ["fest"]))
  assert.equal(remove.mock.callCount(), 0)
  const confirm = reply.components[0]
    .toJSON()
    .components.flatMap((component) => component.components ?? [])
    .find((control) => control.custom_id === "festivity/owner/delete/fest")
  await handleFestivityInteraction(interaction(confirm.custom_id))
  assert.deepEqual(remove.mock.calls[0].arguments[0], { where: { id: "fest", guildId: "guild" } })
})

test("ícone único cobre o aniversário da Nemu e de membros até meia-noite e restaura a festividade", async () => {
  const state = {
    defaultKey: "base",
    defaultName: "Servidor",
    birthdayKey: "party",
    birthdayImage: "birthday",
    appliedKey: null,
    appliedIcon: null,
    previewUntil: null,
    previewImage: null,
  }
  const event = {
    id: "fest",
    name: "Natal",
    updatedAt: new Date(0),
    serverName: "Servidor Natal",
    image: "calendar",
    startDay: date("24/12"),
    endDay: date("27/12"),
  }
  const edits = []
  const guild = {
    id: "guild",
    name: "Servidor",
    icon: "orig",
    fetch: async () => guild,
    members: {
      fetchMe: async () => ({ permissions: { has: () => true } }),
      fetch: async (id) => {
        if (id === "outsider") throw { code: 10007 }
        return { id }
      },
    },
    edit: async ({ icon, name }) => {
      if (icon) {
        edits.push(icon)
        guild.icon = icon
      }

      if (name) guild.name = name
      return guild
    },
  }
  prisma.festivitySettings.findUnique = prisma.festivitySettings.findUniqueOrThrow = async () => state
  prisma.festivitySettings.update = async ({ data }) => Object.assign(state, data)
  prisma.festivity.findMany = async () => [event]
  prisma.festivity.findUniqueOrThrow = async () => event
  prisma.birthday.findMany = async ({ where }) =>
    where.month !== 12
      ? []
      : where.day === 25
        ? [{ userId: "outsider" }, { userId: "nemu" }]
        : where.day === 26
          ? [{ userId: "member" }]
          : [{ userId: "outsider" }]

  await syncFestivity(guild, new Date("2026-12-25T02:59:59Z"))
  assert.deepEqual(edits, ["calendar"])
  await syncFestivity(guild, new Date("2026-12-25T03:00:00Z"))
  assert.equal(guild.name, "Servidor Natal")
  assert.deepEqual(edits, ["calendar", "birthday"])
  state.previewUntil = new Date("2026-12-26T02:50:00Z")
  state.previewImage = "preview"
  await syncFestivity(guild, new Date("2026-12-25T20:00:00Z"))
  await syncFestivity(guild, new Date("2026-12-26T02:59:59Z"))
  assert.equal(state.previewImage, null)
  await syncFestivity(guild, new Date("2026-12-26T03:00:00Z"))
  assert.deepEqual(edits, ["calendar", "birthday"])
  await syncFestivity(guild, new Date("2026-12-27T03:00:00Z"))
  assert.deepEqual(edits, ["calendar", "birthday", "calendar"])
})

test("calendário cria pelo modal e remove o ícone padrão mediante confirmação", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-17T12:00:00Z") })
  const { handleFestivityInteraction } = await import("../build/discord/events/festivity/controls.js")
  const settings = {
    defaultKey: "old-key",
    defaultImage: "old-image",
    appliedKey: "default:old-key",
    appliedIcon: "old-icon",
  }
  const items = []
  const mockImage = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOqAAgAAAAAASUVORK5CYII=",
    "base64",
  )
  t.mock.method(globalThis, "fetch", async () => new Response(mockImage))
  const update = t.mock.fn(async ({ data }) => Object.assign(settings, data))
  const save = t.mock.fn(async ({ update }) => Object.assign(settings, update))
  prisma.festivitySettings.findUnique = async () => settings
  prisma.festivitySettings.upsert = save
  prisma.festivitySettings.update = update
  prisma.festivity.findMany = async () => items
  prisma.festivity.create = async ({ data }) => {
    const item = { id: "fest", updatedAt: new Date(), ...data }
    items.push(item)
    return item
  }

  const guild = {
    id: "guild",
    name: "Servidor",
    icon: "old-icon",
    fetch: async () => guild,
    members: { fetchMe: async () => ({ permissions: { has: () => true } }) },
    edit: async ({ icon }) => {
      if (icon !== undefined) guild.icon = icon
      return guild
    },
  }
  let reply
  function interaction(customId, values = [], fields) {
    return {
      customId,
      values,
      guild,
      user: { id: "owner" },
      memberPermissions: { has: () => true },
      fields,
      message: { flags: new MessageFlagsBitField([MessageFlags.Ephemeral, MessageFlags.IsComponentsV2]) },
      isButton: () => !values.length && !fields,
      isStringSelectMenu: () => values.length > 0,
      isModalSubmit: () => !!fields,
      deferUpdate: async () => {},
      deferReply: async () => {},
      showModal: async (modal) => {
        reply = modal.toJSON()
      },
      editReply: async (payload) => {
        reply = payload
      },
      reply: async (payload) => {
        reply = payload
      },
    }
  }

  await handleFestivityInteraction(interaction("festivity/owner/actions", ["festivity/owner/remove-default"]))
  assert.equal(settings.defaultKey, "old-key")
  assert.equal(guild.icon, "old-icon")
  const confirm = reply.components[0]
    .toJSON()
    .components.flatMap((component) => component.components ?? [])
    .find((control) => control.custom_id === "festivity/owner/confirm-remove-default")
  await handleFestivityInteraction(interaction(confirm.custom_id))
  assert.deepEqual(save.mock.calls[0].arguments[0].update, { defaultImage: null, defaultKey: null })
  assert.equal(guild.icon, null)
  assert.equal(settings.appliedIcon, null)
  assert.match(JSON.stringify(reply.components[0].toJSON()), /Sem ícone padrão/)

  await handleFestivityInteraction(interaction("festivity/owner/actions", ["festivity/owner/create"]))
  assert.equal(reply.custom_id, "festivity/owner/save-create")
  assert.deepEqual(
    reply.components.map((row) => row.components[0].required),
    [true, true, true, false, true],
  )
  const fields = {
    name: "Festividade de fevereiro",
    start: "10/02",
    end: "11/02",
    server_name: "",
    image_url: "https://cdn.discordapp.com/attachments/1/2/icon.png",
  }
  await handleFestivityInteraction(
    interaction(reply.custom_id, [], { getTextInputValue: (id) => fields[id] }),
  )
  assert.equal(items.length, 1)
  assert.equal(items[0].startDay, date("10/02"))
  assert.match(items[0].image, /^data:image\/png;base64,/)
  assert.equal(guild.icon, null)
  assert.match(JSON.stringify(reply.components[0].toJSON()), /Festividade de fevereiro.*cadastrada/)
})

test("sem ícone padrão, calendário e aniversários ainda usam suas imagens e voltam a remover o ícone", async () => {
  const settings = {
    defaultKey: null,
    defaultImage: null,
    birthdayKey: "cake",
    birthdayImage: "birthday",
    appliedKey: null,
    appliedIcon: null,
  }
  const item = {
    id: "fest",
    name: "Natal",
    updatedAt: new Date(0),
    startDay: date("24/12"),
    endDay: date("25/12"),
    image: "christmas",
  }
  const edits = []
  prisma.festivitySettings.findUnique = prisma.festivitySettings.findUniqueOrThrow = async () => settings
  prisma.festivitySettings.update = async ({ data }) => Object.assign(settings, data)
  prisma.festivity.findMany = async () => [item]
  prisma.festivity.findUniqueOrThrow = async () => item
  prisma.birthday.findMany = async ({ where }) => (where.day === 25 ? [{ userId: "nemu" }] : [])
  const guild = {
    id: "guild",
    icon: "legacy",
    name: "Servidor",
    fetch: async () => guild,
    members: {
      fetchMe: async () => ({ permissions: { has: () => true } }),
      fetch: async () => ({ id: "nemu" }),
    },
    edit: async ({ icon }) => {
      edits.push(icon)
      guild.icon = icon
      return guild
    },
  }
  await syncFestivity(guild, new Date("2026-12-23T03:00:00Z"))
  await syncFestivity(guild, new Date("2026-12-23T12:00:00Z"))
  settings.previewImage = "preview"
  settings.previewUntil = new Date("2026-12-23T13:03:00Z")
  await syncFestivity(guild, new Date("2026-12-23T13:02:00Z"))
  await syncFestivity(guild, new Date("2026-12-23T13:03:00Z"))
  await syncFestivity(guild, new Date("2026-12-24T03:00:00Z"))
  await syncFestivity(guild, new Date("2026-12-25T03:00:00Z"))
  await syncFestivity(guild, new Date("2026-12-26T03:00:00Z"))
  assert.deepEqual(edits, [null, "preview", null, "christmas", "birthday", null])
})
