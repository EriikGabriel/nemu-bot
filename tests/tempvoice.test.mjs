import { test } from "node:test"
import assert from "node:assert/strict"
import {
  ActivityType,
  PermissionFlagsBits as P,
  PermissionsBitField,
  Collection,
  MessageFlags,
  MessageFlagsBitField,
  RESTJSONErrorCodes,
  VoiceChannel,
} from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
const { prisma } = await import("../build/database/index.js")
const { accessOverwrites, authorize } = await import("../build/discord/features/tempvoice/roomAccess.js")
const { reconcile, settleChannel, cancelDeletion, noteJoin, noteLeave } = await import("../build/discord/features/tempvoice/roomLifecycle.js")
const { serialize } = await import("../build/discord/features/tempvoice/roomLock.js")
const guild = {
  id: "guild",
  maximumBitrate: 96000,
  client: { user: { id: "bot", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" } },
  roles: {
    cache: new Collection([
      ["guild", { id: "guild", permissions: new PermissionsBitField() }],
      ["member", { id: "member", permissions: new PermissionsBitField([P.Connect, P.ViewChannel]) }],
      ["mod", { id: "mod", permissions: new PermissionsBitField(P.ManageChannels) }],
    ]),
  },
}
const permits = (overwrite, permission) => overwrite.allow.includes(permission)
const denies = (overwrite, permission) => overwrite.deny.includes(permission)

test("closed/hidden deny role allows; guests override; blocked users denied; moderator and owner retained", () => {
  for (const mode of ["OPEN", "CLOSED", "HIDDEN"]) {
    const overwrites = accessOverwrites(guild, "owner", mode, [
      { userId: "guest", kind: "ALLOW" },
      { userId: "blocked", kind: "BLOCK" },
    ])
    const at = (id) => overwrites.find((o) => o.id === id)
    assert.equal(permits(at("member"), P.Connect), mode === "OPEN")
    assert.equal(denies(at("member"), P.Connect), mode !== "OPEN")
    assert.equal(denies(at("member"), P.ViewChannel), mode === "HIDDEN")
    for (const id of ["owner", "bot", "mod", "guest"]) assert.ok(permits(at(id), P.Connect))
    assert.ok(denies(at("blocked"), P.Connect))
    assert.ok(denies(at("blocked"), P.ViewChannel))
    assert.ok(denies(at("owner"), P.ManageRoles))
  }
})
test("creation lock serializes simultaneous work and recovers from failure", async () => {
  let active = 0,
    maximum = 0
  await Promise.all(
    Array.from({ length: 8 }, () =>
      serialize("create:test", async () => {
        active++
        maximum = Math.max(maximum, active)
        await new Promise((r) => setTimeout(r, 2))
        active--
      }),
    ),
  )
  assert.equal(maximum, 1)
  await assert.rejects(
    serialize("create:test", async () => {
      throw Error("failed")
    }),
  )
  assert.equal(await serialize("create:test", async () => 42), 42)
})
test("authorization rejects strangers, former owners and other guilds", async () => {
  prisma.tempVoiceChannel.findUnique = async () => ({ ownerId: "owner", systemId: "system", access: [] })
  prisma.tempVoiceSystem.findUnique = async () => ({ guildId: "guild" })
  const member = (id) => ({ id, guild, permissions: new PermissionsBitField() })
  await assert.rejects(authorize(member("stranger"), "room"), /Somente/)
  await assert.rejects(
    authorize(
      { ...member("mod"), permissions: new PermissionsBitField(P.ManageChannels) },
      "room",
      "old-owner",
    ),
    /dono mudou/,
  )
  await assert.rejects(authorize(member("former-owner"), "room"), /Somente/)
  await assert.rejects(
    authorize({ ...member("owner"), guild: { ...guild, id: "other" } }, "room"),
    /outro servidor/,
  )
})

function channel(members, id = "room") {
  const voice = Object.create(VoiceChannel.prototype)
  Object.defineProperties(voice, {
    id: { value: id },
    name: { value: "Sala" },
    userLimit: { value: 0, writable: true },
    bitrate: { value: 64000, writable: true },
    guild: { value: guild },
    fetch: { value: async () => voice },
    members: { get: () => members },
    permissionOverwrites: { value: { set: async () => {} } },
    send: { value: async () => assert.fail("Publicação inesperada"), writable: true },
  })
  return voice
}

test("owner transfer chooses longest present human; restart falls back to smallest ID", async () => {
  let owner = "gone"
  prisma.tempVoiceChannel.findUnique = async () => ({
    ownerId: owner,
    channelId: "room",
    systemId: "system",
    privacy: "OPEN",
    access: [],
    lastActiveAt: new Date(),
    system: { deleteDelay: 5 },
  })
  prisma.tempVoiceChannel.findUniqueOrThrow = prisma.tempVoiceChannel.findUnique
  prisma.tempVoiceAccess.deleteMany = async () => ({ count: 0 })
  prisma.tempVoiceChannel.update = async ({ data }) => {
    if (data.ownerId) owner = data.ownerId
    return {}
  }
  prisma.$transaction = async (items) => Promise.all(items)
  const members = new Collection([
    ["20", { id: "20", user: { bot: false } }],
    ["10", { id: "10", user: { bot: false } }],
    ["5", { id: "5", user: { bot: true } }],
  ])
  const voice = channel(members)
  await settleChannel(voice)
  assert.equal(owner, "10")
  owner = "gone"
  noteJoin("room", "20")
  await new Promise((r) => setTimeout(r, 2))
  noteJoin("room", "10")
  await settleChannel(voice)
  assert.equal(owner, "20")
  noteLeave("room", "20")
  noteLeave("room", "10")
})
test("empty-room deletion is cancelled by reentry and survives reconciliation", async () => {
  let deleted = 0,
    rows = 0
  const members = new Collection()
  const voice = channel(members)
  Object.defineProperty(voice, "delete", {
    value: async () => {
      deleted++
    },
  })
  guild.channels = { fetch: async () => voice }
  prisma.tempVoiceChannel.findUnique = async () => ({
    ownerId: "10",
    systemId: "system",
    lastActiveAt: new Date(),
    system: { deleteDelay: 0.03 },
  })
  prisma.tempVoiceChannel.deleteMany = async () => {
    rows++
    return { count: 1 }
  }
  await settleChannel(voice)
  cancelDeletion("room")
  members.set("10", { id: "10", user: { bot: false } })
  await settleChannel(voice)
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(deleted, 0)
  members.clear()
  await settleChannel(voice)
  await new Promise((r) => setTimeout(r, 70))
  assert.equal(deleted, 1)
  assert.equal(rows, 1)
})

test("estado explícito pode ser repetido e autocomplete consulta apenas sistemas deste servidor", async () => {
  const { command } = await import("../build/discord/commands/tempvoice/command.js")
  await import("../build/discord/commands/tempvoice/system/state.js")
  const { systemChoices } = await import("../build/discord/events/tempvoice/autocomplete.js")
  const writes = []
  const interaction = {
    guild: { id: "guild" },
    memberPermissions: { has: () => true },
    options: { getString: () => "Jogos", getBoolean: () => false, getFocused: () => "jog" },
    reply: async () => {},
  }
  prisma.tempVoiceSystem.updateMany = async (args) => {
    writes.push(args)
    return { count: 1 }
  }
  const state = command.modules.find((module) => module.group === "system" && module.name === "state")
  await state.run(interaction)
  await state.run(interaction)
  assert.deepEqual(
    writes,
    Array(2).fill({ where: { guildId: "guild", name: "Jogos" }, data: { enabled: false } }),
  )
  prisma.tempVoiceSystem.findMany = async ({ where }) => {
    assert.deepEqual(where, { guildId: "guild", name: { contains: "jog", mode: "insensitive" } })
    return [{ name: "Jogos" }]
  }
  assert.deepEqual(await systemChoices(interaction), [{ name: "Jogos", value: "Jogos" }])
  interaction.memberPermissions.has = () => false
  assert.deepEqual(await systemChoices(interaction), [])
})

test("criação publica no chat da sala sem DM e uma falha de envio preserva a sala", async (t) => {
  t.mock.method(console, "error", () => {})
  const { handleVoiceStateUpdate } = await import("../build/discord/events/tempvoice/voiceStateUpdate.js")
  const entry = channel(new Collection(), "entry")
  entry.userLimit = 8
  entry.bitrate = 80000
  const room = channel(new Collection())
  const member = {
    id: "owner",
    displayName: "Pessoa",
    user: { bot: false },
    guild,
    voice: {
      channelId: entry.id,
      async setChannel(voice) {
        this.channelId = voice.id
      },
    },
    send: t.mock.fn(),
  }
  let record
  let failToPublish = false
  room.send = t.mock.fn(async (payload) => {
    assert.equal(member.voice.channelId, room.id)
    assert.equal(payload.flags, MessageFlags.IsComponentsV2)
    assert.equal(payload.content, undefined)
    const card = payload.components[0].toJSON()
    const rows = card.components
      .flatMap((component) => component.components ?? [])
      .filter((component) => component.custom_id)
    assert.deepEqual(
      rows.map((component) => component.custom_id),
      [
        "tv-public/room/settings",
        "tv-public/room/access",
        "tv-public/room/panel",
        "tv-public/room/apply-profile",
      ],
    )
    assert.doesNotMatch(JSON.stringify(card), /<@|Convidados:|Bloqueados:|Limite:|Privacidade:/)
    if (failToPublish) throw { code: RESTJSONErrorCodes.MissingPermissions }
    return { id: "new-panel" }
  })
  const removeRoom = t.mock.fn()
  Object.defineProperty(room, "delete", { value: removeRoom })
  const create = t.mock.fn(async () => room)
  guild.channels = { create, fetch: async () => room }
  prisma.tempVoiceChannel.findUnique = async ({ where }) => (where.channelId === room.id ? record : null)
  prisma.tempVoiceChannel.findFirst = async () => null
  prisma.tempVoiceJoinChannel.findUnique = async () => ({
    systemId: "system",
    templateType: "GAMES",
    system: { enabled: true, categoryId: "category" },
  })
  prisma.tempVoiceTemplate.findUnique = async () => ({
    nameTemplate: "Sala {number} de {user}",
    privacy: "OPEN",
    type: "GAMES",
    inheritVoiceSettings: true,
    ...(failToPublish ? { userLimit: 0, bitrate: 32000 } : {}),
  })
  let sequence = 0
  prisma.tempVoiceSystem.update = async ({ where, data }) => {
    assert.equal(where.id, "system")
    assert.deepEqual(data, { roomSequence: { increment: 1 } })
    return { roomSequence: ++sequence }
  }
  prisma.tempVoiceChannel.create = async ({ data }) => (record = { ...data, panelMessageId: null })
  prisma.tempVoiceChannel.updateMany = async ({ data }) => {
    Object.assign(record, data)
    return { count: 1 }
  }

  for (const failure of [false, true]) {
    failToPublish = failure
    member.voice.channelId = entry.id
    await handleVoiceStateUpdate({ channelId: null }, { channelId: entry.id, channel: entry, member })
    assert.equal(member.voice.channelId, room.id)
    assert.equal(record.ownerId, member.id)
    assert.equal(record.panelMessageId, failure ? null : "new-panel")
  }

  failToPublish = false
  prisma.tempVoiceChannel.findFirst = async () => record
  member.voice.channelId = entry.id
  await handleVoiceStateUpdate({ channelId: null }, { channelId: entry.id, channel: entry, member })
  assert.equal(record.panelMessageId, "new-panel")
  assert.equal(room.send.mock.callCount(), 3)
  assert.deepEqual(
    create.mock.calls.map(({ arguments: [options] }) => [options.name, options.userLimit, options.bitrate]),
    [
      ["Sala 1 de Pessoa", 8, 80000],
      ["Sala 2 de Pessoa", 0, 32000],
    ],
  )
  assert.equal(member.send.mock.callCount(), 0)
  assert.equal(removeRoom.mock.callCount(), 0)
})

test("salas GAMES usam a imagem da atividade e trocam o controle por emojis mapeados", async () => {
  const { handleVoiceStateUpdate } = await import("../build/discord/events/tempvoice/voiceStateUpdate.js")
  const entry = channel(new Collection(), "entry")
  const room = channel(new Collection())
  const applicationId = "123456789012345678"
  const largeImage = "123456789012345679"
  const smallImage = "123456789012345680"
  const appAsset = (image) => `https://cdn.discordapp.com/app-assets/${applicationId}/${image}.png?size=128`
  const proxyAsset = "external/hash/https/example.com/game.png"
  const activity = {
    type: ActivityType.Playing,
    name: "Jogo",
    applicationId,
    assets: { largeImage, smallImage },
  }
  const member = {
    id: "owner",
    user: { bot: false },
    displayName: "Pessoa",
    guild,
    voice: {
      channelId: entry.id,
      async setChannel(voice) {
        this.channelId = voice.id
      },
    },
  }
  let templateType, nameTemplate, record, thumbnail, name
  guild.channels = {
    create: async (options) => {
      name = options.name
      return room
    },
  }
  prisma.tempVoiceJoinChannel.findUnique = async () => ({
    systemId: "system",
    templateType,
    system: { enabled: true, categoryId: "category" },
  })
  prisma.tempVoiceTemplate.findUnique = async () => ({ nameTemplate, privacy: "OPEN", type: templateType })
  prisma.tempVoiceChannel.findFirst = async () => null
  prisma.tempVoiceChannel.findUnique = async ({ where }) => (where.channelId === room.id ? record : null)
  prisma.tempVoiceChannel.create = async ({ data }) => (record = { ...data, panelMessageId: null })
  prisma.tempVoiceChannel.updateMany = async () => ({ count: 1 })
  room.send = async ({ components }) => {
    thumbnail = components[0].toJSON().components[0].accessory
    return { id: "game-panel" }
  }

  for (const scenario of [
    { type: "GAMES", game: activity, image: appAsset(largeImage) },
    {
      type: "GAMES",
      game: { ...activity, assets: { largeImage: "https://example.com/game.png", smallImage } },
      image: appAsset(smallImage),
    },
    {
      type: "GAMES",
      game: { ...activity, assets: { largeImage: `mp:${proxyAsset}` } },
      image: `https://media.discordapp.net/${proxyAsset}`,
    },
    { type: "GAMES", game: { ...activity, assets: null }, image: null },
    { type: "GAMES", game: null, image: null },
    { type: "GAMES", game: { ...activity, name: "Minecraft" }, image: appAsset(largeImage), emoji: "⛏️" },
    { type: "GAMES", game: { ...activity, name: "CS2", assets: null }, image: null, emoji: "🎯" },
    { type: "GAMES", game: { ...activity, name: "Fortnite Creative" }, image: appAsset(largeImage) },
    {
      type: "GAMES",
      game: { ...activity, name: "Rocket League" },
      image: appAsset(largeImage),
      template: "⭐ {game}",
      emoji: "⭐",
    },
    { type: "QUARTINHOS", game: { ...activity, name: "Minecraft" }, image: null },
  ]) {
    templateType = scenario.type
    nameTemplate = scenario.template ?? "🎮 {game}"
    member.presence = scenario.game
      ? { activities: [{ ...activity, type: ActivityType.Streaming, name: "Stream" }, scenario.game] }
      : null
    member.voice.channelId = entry.id
    await handleVoiceStateUpdate({ channelId: null }, { channelId: entry.id, channel: entry, member })
    assert.equal(name, `${scenario.emoji ?? "🎮"} ${scenario.game?.name ?? "Jogando"}`)
    assert.equal(record.gameArtworkUrl, scenario.image)
    assert.equal(thumbnail.media.url, scenario.image ?? guild.client.user.displayAvatarURL())
  }
})

test("reconciliação substitui o conteúdo legado e repõe o cartão ausente sem duplicar", async (t) => {
  t.mock.method(console, "error", () => {})
  const voice = channel(new Collection([["owner", { id: "owner" }]]))
  const gameArtworkUrl =
    "https://cdn.discordapp.com/app-assets/123456789012345678/123456789012345679.png?size=128"
  const record = {
    channelId: voice.id,
    panelMessageId: "old-panel",
    gameArtworkUrl,
    ownerId: "owner",
    privacy: "OPEN",
    access: [],
    system: { guildId: guild.id },
  }
  let patchError
  const patch = t.mock.fn(async (route, { body }) => {
    assert.equal(route, `/channels/room/messages/${record.panelMessageId}`)
    assert.equal(body.content, null)
    assert.deepEqual(body.embeds, [])
    assert.equal(body.flags, MessageFlags.IsComponentsV2)
    assert.equal(body.components[0].type, 17)
    if (patchError) throw { code: patchError }
  })
  Object.defineProperty(voice, "client", { value: { rest: { patch } } })
  voice.send = t.mock.fn(async () => ({ id: "replacement" }))
  guild.channels = { fetch: async () => voice }
  const client = { guilds: { cache: new Collection([[guild.id, guild]]) } }
  prisma.tempVoiceChannel.findMany = async () => [record]
  prisma.tempVoiceChannel.findUnique = async () => record
  prisma.tempVoiceChannel.findUniqueOrThrow = async () => record
  prisma.tempVoiceChannel.update = async () => ({})
  prisma.tempVoiceChannel.updateMany = async ({ where, data }) => {
    assert.deepEqual(where, { channelId: voice.id, panelMessageId: record.panelMessageId })
    Object.assign(record, data)
    return { count: 1 }
  }

  await reconcile(client)
  assert.equal(record.panelMessageId, "old-panel")
  assert.equal(voice.send.mock.callCount(), 0)
  assert.equal(
    patch.mock.calls[0].arguments[1].body.components[0].components[0].accessory.media.url,
    gameArtworkUrl,
  )
  patchError = RESTJSONErrorCodes.MissingPermissions
  await reconcile(client)
  assert.equal(record.panelMessageId, "old-panel")
  assert.equal(voice.send.mock.callCount(), 0)
  patchError = RESTJSONErrorCodes.UnknownMessage
  await reconcile(client)
  assert.equal(record.panelMessageId, "replacement")
  patchError = undefined
  await reconcile(client)
  assert.equal(patch.mock.callCount(), 4)
  assert.equal(voice.send.mock.callCount(), 1)
  assert.equal(
    voice.send.mock.calls[0].arguments[0].components[0].toJSON().components[0].accessory.media.url,
    gameArtworkUrl,
  )
})

test("controles públicos são redirecionados e o painel efêmero usa os dados atualizados", async (t) => {
  t.mock.method(console, "error", () => {})
  const { handleTempVoiceInteraction } = await import("../build/discord/events/tempvoice/controls.js")
  const voice = channel(new Collection())
  const member = { id: "owner", guild, permissions: new PermissionsBitField(P.ManageChannels) }
  const record = {
    ownerId: member.id,
    systemId: "system",
    privacy: "OPEN",
    access: [
      { userId: "guest-id", kind: "ALLOW" },
      { userId: "blocked-id", kind: "BLOCK" },
    ],
  }
  guild.channels = { fetch: async () => voice }
  guild.members = { fetch: async () => member }
  prisma.tempVoiceSystem.findUnique = async () => ({ guildId: guild.id })
  prisma.tempVoiceChannel.findUnique = async () => record
  prisma.tempVoiceChannel.findUniqueOrThrow = async () => record
  let writes = 0
  prisma.tempVoiceChannel.update = async ({ data }) => {
    writes++
    return Object.assign(record, data)
  }
  let reply
  const interaction = {
    guild,
    customId: "tv/room/privacy",
    user: { id: member.id },
    values: ["CLOSED"],
    message: { flags: new MessageFlagsBitField() },
    isButton: () => true,
    isStringSelectMenu: () => false,
    isUserSelectMenu: () => false,
    isModalSubmit: () => false,
    reply: async (payload) => {
      reply = payload
    },
    async deferReply({ flags }) {
      assert.equal(flags, MessageFlags.Ephemeral)
      this.deferred = true
    },
    editReply: async (payload) => {
      reply = payload
    },
  }
  await handleTempVoiceInteraction(interaction)
  assert.deepEqual(reply, {
    flags: MessageFlags.Ephemeral,
    content: "Use os menus no chat da sala ou /room panel para ver o resumo.",
  })

  interaction.customId = "tv/room/privacy/owner"
  interaction.isButton = () => false
  interaction.isStringSelectMenu = () => true
  interaction.message.flags = new MessageFlagsBitField(MessageFlags.Ephemeral)
  await handleTempVoiceInteraction(interaction)
  assert.equal(writes, 1)
  assert.match(reply.embeds[0].data.description, /Privacidade: Fechada/)
  assert.match(reply.embeds[0].data.description, /Convidados: <@guest-id>/)
  assert.match(reply.embeds[0].data.description, /Bloqueados: <@blocked-id>/)
  assert.deepEqual(reply.components, [])

  record.ownerId = "new-owner"
  await handleTempVoiceInteraction(interaction)
  assert.match(reply.content, /O dono mudou/)
  assert.equal(writes, 1)

  interaction.customId = "tv/room/privacy/new-owner"
  await handleTempVoiceInteraction(interaction)
  assert.equal(writes, 2)
  assert.equal(reply.embeds[0].data.description, undefined)
  assert.equal(reply.content, "Configuração atualizada.")
  assert.deepEqual(reply.components, [])

  interaction.isButton = () => true
  interaction.isStringSelectMenu = () => false
  await handleTempVoiceInteraction(interaction)
  const privacyOptions = reply.components[0].toJSON().components[0].options
  assert.ok(privacyOptions.every((option) => !option.default))
})

test("cartão compartilhado valida bitrate, status e acesso ao perfil", async (t) => {
  t.mock.method(console, "error", () => {})
  const { handleTempVoiceInteraction } = await import("../build/discord/events/tempvoice/controls.js")
  const voice = channel(new Collection())
  const edit = t.mock.fn(async ({ bitrate }) => {
    voice.bitrate = bitrate
    return voice
  })
  Object.defineProperty(voice, "edit", { value: edit })
  const put = t.mock.fn(async () => {})
  Object.defineProperty(voice, "client", { value: { rest: { put } } })
  const record = {
    ownerId: "owner",
    panelMessageId: "public-panel",
    systemId: "system",
    privacy: "HIDDEN",
    access: [{ userId: "guest", kind: "ALLOW" }],
  }
  guild.channels = { fetch: async () => voice }
  guild.members = {
    fetch: async (id) => ({
      id,
      guild,
      permissions: new PermissionsBitField(id === "mod" ? P.ManageChannels : 0n),
    }),
  }
  prisma.tempVoiceSystem.findUnique = async () => ({ guildId: guild.id })
  prisma.tempVoiceChannel.findUnique = async () => record
  prisma.tempVoiceChannel.findUniqueOrThrow = async () => record
  const message = { id: record.panelMessageId, flags: new MessageFlagsBitField(MessageFlags.IsComponentsV2) }
  function interaction(id, type, customId, value, source = message) {
    return {
      guild,
      channelId: voice.id,
      user: { id },
      customId,
      values: [value],
      message: source,
      fields: {
        getTextInputValue: (key) => {
          assert.equal(key, "bitrate")
          return value
        },
      },
      isButton: () => type === "button",
      isStringSelectMenu: () => type === "select",
      isUserSelectMenu: () => false,
      isModalSubmit: () => type === "modal",
      reply: t.mock.fn(async () => {}),
      showModal: t.mock.fn(async () => {}),
      editReply: t.mock.fn(async () => {}),
      async deferReply({ flags }) {
        assert.equal(flags, MessageFlags.Ephemeral)
        this.deferred = true
      },
    }
  }
  const reply = (request) => request.reply.mock.calls[0].arguments[0]

  const guest = interaction("guest", "select", "tv-public/room/access", "privacy")
  await handleTempVoiceInteraction(guest)
  assert.equal(reply(guest).flags, MessageFlags.Ephemeral)
  assert.match(reply(guest).content, /Somente o dono/)
  const ownerPanel = interaction("owner", "button", "tv-public/room/panel")
  const moderatorPanel = interaction("mod", "button", "tv-public/room/panel")
  await handleTempVoiceInteraction(ownerPanel)
  await handleTempVoiceInteraction(moderatorPanel)
  assert.equal(reply(ownerPanel).flags, MessageFlags.Ephemeral)
  assert.match(reply(ownerPanel).embeds[0].data.description, /Bitrate: 64 kb\/s/)
  assert.deepEqual(reply(ownerPanel).components, [])
  assert.equal(reply(moderatorPanel).embeds[0].data.description, undefined)

  const bitrateMenu = interaction("owner", "select", "tv-public/room/settings", "bitrate")
  await handleTempVoiceInteraction(bitrateMenu)
  const modal = bitrateMenu.showModal.mock.calls[0].arguments[0].toJSON()
  assert.equal(modal.custom_id, "tv/room/bitrate/owner")
  assert.equal(modal.components[0].components[0].value, "64000")

  const statusMenu = interaction("owner", "select", "tv-public/room/settings", "status")
  await handleTempVoiceInteraction(statusMenu)
  const statusModal = statusMenu.showModal.mock.calls[0].arguments[0].toJSON()
  assert.equal(statusModal.components[0].components[0].max_length, 500)
  const invalidStatus = interaction("owner", "modal", statusModal.custom_id, "x".repeat(501))
  invalidStatus.fields.getTextInputValue = () => "x".repeat(501)
  await handleTempVoiceInteraction(invalidStatus)
  assert.match(invalidStatus.editReply.mock.calls[0].arguments[0].content, /até 500 caracteres/)

  for (const value of [" Partida em andamento ", " "]) {
    const status = interaction("owner", "modal", statusModal.custom_id, value)
    status.fields.getTextInputValue = (key) => {
      assert.equal(key, "status")
      return value
    }
    await handleTempVoiceInteraction(status)
    assert.match(status.editReply.mock.calls[0].arguments[0].content, /Status do canal/)
  }

  assert.deepEqual(
    put.mock.calls.map((call) => call.arguments),
    [
      ["/channels/room/voice-status", { body: { status: "Partida em andamento" } }],
      ["/channels/room/voice-status", { body: { status: null } }],
    ],
  )

  for (const invalid of ["7999", "96001", "1e4", "12000.5", ""]) {
    const attempt = interaction("owner", "modal", modal.custom_id, invalid)
    await handleTempVoiceInteraction(attempt)
    assert.match(attempt.editReply.mock.calls[0].arguments[0].content, /8000 a 96000/)
  }

  assert.equal(edit.mock.callCount(), 0)
  const valid = interaction("owner", "modal", modal.custom_id, "96000")
  await handleTempVoiceInteraction(valid)
  assert.equal(edit.mock.callCount(), 1)
  assert.deepEqual(edit.mock.calls[0].arguments, [{ bitrate: 96000 }])
  assert.match(valid.editReply.mock.calls[0].arguments[0].embeds[0].data.description, /Bitrate: 96 kb\/s/)

  record.ownerId = "next-owner"
  const stale = interaction("owner", "modal", modal.custom_id, "8000")
  await handleTempVoiceInteraction(stale)
  assert.match(stale.editReply.mock.calls[0].arguments[0].content, /O dono mudou/)
  assert.equal(edit.mock.callCount(), 1)
  const newOwnerMenu = interaction("next-owner", "select", "tv-public/room/settings", "bitrate")
  await handleTempVoiceInteraction(newOwnerMenu)
  const freshModal = newOwnerMenu.showModal.mock.calls[0].arguments[0].toJSON()
  assert.equal(freshModal.custom_id, "tv/room/bitrate/next-owner")

  prisma.tempVoiceProfile.findUnique = t.mock.fn(async ({ where }) => {
    assert.deepEqual(where.guildId_userId, { guildId: guild.id, userId: "next-owner" })
    return { name: "Sala salva", userLimit: 5, bitrate: 64000, privacy: "HIDDEN" }
  })
  const deniedProfile = interaction("mod", "button", "tv-public/room/apply-profile")
  await handleTempVoiceInteraction(deniedProfile)
  assert.match(deniedProfile.editReply.mock.calls[0].arguments[0].content, /Somente o dono atual/)
  assert.equal(prisma.tempVoiceProfile.findUnique.mock.callCount(), 0)
  prisma.tempVoiceProfile.upsert = t.mock.fn(async () => {})
  const save = interaction("next-owner", "select", "tv-public/room/settings", "save-profile")
  await handleTempVoiceInteraction(save)
  assert.equal(save.editReply.mock.calls[0].arguments[0].content, "Perfil salvo para este servidor.")
  assert.deepEqual(prisma.tempVoiceProfile.upsert.mock.calls[0].arguments[0].where, {
    guildId_userId: { guildId: guild.id, userId: "next-owner" },
  })
  const profile = interaction("next-owner", "button", "tv-public/room/apply-profile")
  await handleTempVoiceInteraction(profile)
  assert.equal(profile.editReply.mock.calls[0].arguments[0].content, "Perfil aplicado à sala.")
  assert.deepEqual(edit.mock.calls[1].arguments, [{ name: "Sala salva", userLimit: 5, bitrate: 64000 }])
})

test("perfil pessoal fica no servidor e mantém as permissões individuais da sala", async (t) => {
  const { applyRoomProfile, saveRoomProfile } =
    await import("../build/discord/features/tempvoice/tempvoiceProfile.js")
  const voice = channel(new Collection())
  const edit = t.mock.fn(async () => voice)
  Object.defineProperty(voice, "edit", { value: edit })
  const access = [
    { userId: "guest", kind: "ALLOW" },
    { userId: "blocked", kind: "BLOCK" },
  ]
  const record = { ownerId: "owner", privacy: "HIDDEN", access }
  let saved
  prisma.tempVoiceProfile.upsert = async ({ where, create, update }) => {
    assert.deepEqual(where.guildId_userId, { guildId: guild.id, userId: "owner" })
    assert.deepEqual(update, { name: "Sala", privacy: "HIDDEN", userLimit: 0, bitrate: 64000 })
    saved = create
  }
  prisma.tempVoiceProfile.findUnique = async ({ where }) => {
    assert.deepEqual(where.guildId_userId, { guildId: guild.id, userId: "owner" })
    return saved
  }
  const room = { channel: voice, record }
  await assert.rejects(applyRoomProfile(room), /Salvar perfil/)
  await saveRoomProfile(room)
  assert.ok(!("access" in saved))

  const update = t.mock.fn(async () => ({}))
  prisma.tempVoiceChannel.update = update
  const openedRoom = { channel: voice, record: { ...record, privacy: "OPEN" } }
  const applied = await applyRoomProfile(openedRoom)
  assert.equal(applied.record.privacy, "HIDDEN")
  assert.equal(applied.record.access, access)
  const [settings] = edit.mock.calls[0].arguments
  assert.equal(settings.name, "Sala")
  assert.ok(
    permits(
      settings.permissionOverwrites.find((overwrite) => overwrite.id === "guest"),
      P.Connect,
    ),
  )
  assert.ok(
    denies(
      settings.permissionOverwrites.find((overwrite) => overwrite.id === "blocked"),
      P.Connect,
    ),
  )
  assert.deepEqual(update.mock.calls[0].arguments[0], {
    where: { channelId: voice.id },
    data: { privacy: "HIDDEN" },
  })

  edit.mock.mockImplementation(async () => {
    throw new Error("Falha do Discord")
  })
  prisma.tempVoiceChannel.updateMany = t.mock.fn(async () => ({ count: 1 }))
  await assert.rejects(applyRoomProfile(openedRoom), /Falha do Discord/)
  assert.deepEqual(prisma.tempVoiceChannel.updateMany.mock.calls[0].arguments[0], {
    where: { channelId: voice.id, ownerId: "owner", privacy: "HIDDEN" },
    data: { privacy: "OPEN" },
  })
})
