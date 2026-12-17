import { test } from "node:test"
import assert from "node:assert/strict"
import {
  Collection,
  ComponentType,
  MessageFlags,
  MessageFlagsBitField,
  PermissionFlagsBits as P,
  PermissionsBitField,
} from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
const { prisma } = await import("../build/database/index.js")
const { handleBirthdayInteraction } = await import("../build/discord/events/birthday/controls.js")
const { defaultBirthdayMessage, validateBirthdayMessage } =
  await import("../build/discord/features/birthday/birthdayMessages.js")
const { syncBirthdayRoles, validateBirthdayRole } =
  await import("../build/discord/features/birthday/birthdayRoles.js")
const { announceBirthdays, birthdayDate } =
  await import("../build/discord/features/birthday/birthdayAnnounce.js")

test("painel edita um anúncio e mostra prévia privada sem publicar", async (t) => {
  t.mock.method(console, "error", () => {})
  const config = { birthdayMessage: null }
  prisma.guildConfig.findUnique = async () => config
  const save = t.mock.fn(async ({ update }) => Object.assign(config, update))
  prisma.guildConfig.upsert = save
  const guild = {
    id: "guild",
    name: "Servidor",
    members: { fetch: async () => ({ id: "member", displayName: "Pessoa" }) },
  }
  const responses = []
  function interaction(customId, values = [], fields) {
    return {
      customId,
      values,
      fields,
      guild,
      user: { id: "member" },
      memberPermissions: { has: () => true },
      isButton: () => !fields && !values.length,
      isStringSelectMenu: () => !fields && values.length > 0,
      isModalSubmit: () => !!fields,
      isRoleSelectMenu: () => false,
      isChannelSelectMenu: () => false,
      message: { flags: new MessageFlagsBitField([MessageFlags.Ephemeral, MessageFlags.IsComponentsV2]) },
      deferReply: async () => {},
      deferUpdate: async () => {},
      showModal: async (modal) => responses.push(modal.toJSON()),
      reply: async (payload) => responses.push(payload),
      editReply: async (payload) => responses.push(payload),
    }
  }

  await handleBirthdayInteraction(interaction("birthday-panel/member/actions", ["message"]))
  const modal = responses.at(-1)
  assert.equal(modal.custom_id, "birthday-panel/member/save-message")
  assert.equal(modal.components[1].component.value, defaultBirthdayMessage)

  const message = "Feliz aniversário, {user}! 🎂 {name} no {server} em {date}"
  await handleBirthdayInteraction(interaction(modal.custom_id, [], { getTextInputValue: () => message }))
  assert.equal(config.birthdayMessage, message)
  assert.deepEqual(save.mock.calls[0].arguments[0].where, { guildId: "guild" })
  await handleBirthdayInteraction(interaction("birthday-panel/member/actions", ["preview"]))
  const preview = responses.at(-1)
  assert.deepEqual(preview.allowedMentions, { parse: [] })
  const content = preview.components[0].toJSON().components[0].content
  assert.match(content, /<@member>! 🎂 Pessoa no Servidor em \d{2}\/\d{2}/)
  const [back] = preview.components[0].toJSON().components.flatMap((component) => component.components ?? [])
  assert.equal(back.type, ComponentType.Button)
  await handleBirthdayInteraction(interaction(back.custom_id))
  assert.match(responses.at(-1).components[0].toJSON().components[0].content, /🎂 Aniversários/)
  assert.equal(save.mock.callCount(), 1)

  assert.throws(() => validateBirthdayMessage("{username}"), /Variável desconhecida/)
  assert.throws(() => validateBirthdayMessage("{server}".repeat(10)), /1900/)
  await handleBirthdayInteraction(interaction("birthday-panel/member/actions", ["reset"]))
  assert.equal(config.birthdayMessage, null)
})

test("anúncio personalizado limita menções ao aniversariante e o teste fica sem notificações", async () => {
  const payloads = []
  const channel = {
    isTextBased: () => true,
    isSendable: () => true,
    send: async (payload) => payloads.push(payload),
  }
  const guild = {
    name: "Servidor",
    channels: { fetch: async () => channel },
    members: { fetch: async (id) => ({ id, displayName: `Nome ${id}` }) },
  }
  prisma.birthday.findMany = async () => [{ userId: "111" }, { userId: "222" }]
  prisma.guildConfig.findUnique = async () => ({
    birthdayChannelId: "channel",
    birthdayMessage: "@everyone {user} de {server} em {date}",
  })
  const client = { guilds: { fetch: async () => guild } }
  await announceBirthdays(client, "guild", 5, 2)
  assert.deepEqual(
    payloads.map(({ content, allowedMentions }) => [content, allowedMentions]),
    [
      ["@everyone <@111> de Servidor em 05/02", { parse: [], users: ["111"] }],
      ["@everyone <@222> de Servidor em 05/02", { parse: [], users: ["222"] }],
    ],
  )
  payloads.length = 0
  await announceBirthdays(client, "guild", 5, 2, true)
  assert.match(payloads[0].content, /^\[TESTE 5\/2\]/)
  assert.ok(payloads.every(({ allowedMentions }) => !allowedMentions.users.length))
})

test("cargo distribuído é recuperado e removido após a meia-noite, preservando atribuições manuais", async (t) => {
  t.mock.method(console, "error", () => {})
  const guildId = "guild"
  const roleId = "party"
  const events = []
  const grants = new Map()
  const settings = { birthdayRoleId: roleId }
  const guild = { id: guildId, ownerId: "admin", channels: { cache: new Collection() } }
  const role = { id: roleId, guild, editable: true, managed: false, permissions: new PermissionsBitField() }
  let failFirstRemoval = true
  const member = (id, manual = false) => {
    const cache = new Collection(manual ? [[roleId, role]] : [])
    return {
      id,
      user: { bot: false },
      roles: {
        cache,
        add: async (target) => {
          cache.set(target.id, target)
          events.push(["add", id, target.id])
        },
        remove: async (target) => {
          if (failFirstRemoval) {
            failFirstRemoval = false
            throw { code: 50013 }
          }

          cache.delete(target)
          events.push(["remove", id, target])
        },
      },
    }
  }
  const members = new Map([
    ["member", member("member")],
    ["manual", member("manual", true)],
    ["next", member("next")],
  ])
  guild.roles = { fetch: async () => role }
  guild.members = { fetch: async (target) => members.get(typeof target === "string" ? target : target.user) }
  prisma.guildConfig.findUnique = async () => settings
  prisma.birthday.findMany = async ({ where }) =>
    where.day === 17 ? [{ userId: "member" }, { userId: "manual" }] : [{ userId: "next" }]
  prisma.birthdayRoleGrant.findMany = async () => [...grants.values()]
  prisma.birthdayRoleGrant.upsert = async ({ create }) => grants.set(create.userId, create)
  prisma.birthdayRoleGrant.deleteMany = async ({ where }) => grants.delete(where.userId)

  const before = birthdayDate(new Date("2026-12-18T02:59:59Z"))
  await syncBirthdayRoles(guild, before.day, before.month)
  await syncBirthdayRoles(guild, before.day, before.month)
  assert.deepEqual(events, [["add", "member", roleId]])
  assert.deepEqual([...grants.keys()], ["member"])

  const after = birthdayDate(new Date("2026-12-18T03:00:00Z"))
  await syncBirthdayRoles(guild, after.day, after.month)
  assert.ok(grants.has("member"))
  await syncBirthdayRoles(guild, after.day, after.month)
  assert.deepEqual(events, [
    ["add", "member", roleId],
    ["add", "next", roleId],
    ["remove", "member", roleId],
  ])
  assert.equal(members.get("manual").roles.cache.has(roleId), true)

  settings.birthdayRoleId = null
  await syncBirthdayRoles(guild, after.day, after.month)
  assert.deepEqual(events.at(-1), ["remove", "next", roleId])
  assert.equal(grants.size, 0)

  const actor = { id: "admin", permissions: new PermissionsBitField(P.ManageRoles) }
  assert.doesNotThrow(() => validateBirthdayRole(role, actor))
  assert.throws(
    () => validateBirthdayRole({ ...role, permissions: new PermissionsBitField(P.ManageChannels) }, actor),
    /decorativo/,
  )
  guild.channels.cache.set("private", {
    permissionOverwrites: {
      cache: new Collection([[roleId, { allow: new PermissionsBitField(P.ViewChannel) }]]),
    },
  })
  assert.throws(() => validateBirthdayRole(role, actor), /acesso extra/)
})

test("somente administração edita, envia prévia e restaura a mensagem da Nemu", async (t) => {
  t.mock.method(console, "error", () => {})
  const previous = process.env.MODERATOR_ROLE_IDS
  process.env.MODERATOR_ROLE_IDS = "mod"
  t.after(() => {
    if (previous === undefined) delete process.env.MODERATOR_ROLE_IDS
    else process.env.MODERATOR_ROLE_IDS = previous
  })
  const config = { birthdayMessage: "Parabéns, {user}!", birthdayBotMessage: null }
  prisma.guildConfig.findUnique = async () => config
  const save = t.mock.fn(async ({ update }) => Object.assign(config, update))
  prisma.guildConfig.upsert = save
  prisma.birthday.findUnique = async ({ where }) => {
    assert.equal(where.userId, "nemu")
    return { day: 5, month: 2 }
  }
  const member = { id: "nemu", displayName: "Nemu" }
  const guild = { id: "guild", name: "Servidor", members: { fetch: async () => member } }
  let response

  function interaction(admin, customId, values = [], template) {
    return {
      customId,
      values,
      guild,
      client: { user: { id: "nemu" } },
      user: { id: "actor" },
      member: { roles: ["mod"] },
      memberPermissions: new PermissionsBitField(admin ? P.Administrator : 0n),
      isButton: () => !values.length && template === undefined,
      isStringSelectMenu: () => values.length > 0,
      isModalSubmit: () => template !== undefined,
      isRoleSelectMenu: () => false,
      isChannelSelectMenu: () => false,
      fields: { getTextInputValue: () => template },
      message: { flags: new MessageFlagsBitField([MessageFlags.Ephemeral, MessageFlags.IsComponentsV2]) },
      deferReply: async () => {},
      deferUpdate: async () => {},
      showModal: async (modal) => {
        response = modal.toJSON()
      },
      reply: async (value) => {
        response = value
      },
      editReply: async (value) => {
        response = value
      },
    }
  }
  const menu = "birthday-panel/actor/actions/bot"
  const modalId = "birthday-panel/actor/save-bot-message"

  for (const [id, values, content] of [
    [menu, ["bot-message"]],
    [menu, ["bot-preview"]],
    [menu, ["bot-reset"]],
    [modalId, [], "Tentativa de edição"],
  ]) {
    await handleBirthdayInteraction(interaction(false, id, values, content))
    assert.match(response.content, /Somente administradores/)
    assert.deepEqual(response.flags, ["Ephemeral"])
  }

  await handleBirthdayInteraction(interaction(false, "birthday-panel/actor/back"))
  assert.doesNotMatch(JSON.stringify(response.components[0].toJSON()), /bot-message/)
  assert.equal(save.mock.callCount(), 0)

  await handleBirthdayInteraction(interaction(true, menu, ["bot-message"]))
  assert.equal(response.custom_id, modalId)
  assert.match(response.components[1].component.value, /Hoje é meu aniversário/)
  await handleBirthdayInteraction(
    interaction(true, modalId, [], "Sou {name}. Meu aniversário é {date} no {server}!"),
  )
  assert.equal(config.birthdayBotMessage, "Sou {name}. Meu aniversário é {date} no {server}!")
  assert.equal(config.birthdayMessage, "Parabéns, {user}!")
  await handleBirthdayInteraction(interaction(true, menu, ["bot-preview"]))
  assert.match(
    response.components[0].toJSON().components[0].content,
    /Sou Nemu\. Meu aniversário é 05\/02 no Servidor!/,
  )
  assert.deepEqual(response.allowedMentions, { parse: [] })
  await handleBirthdayInteraction(interaction(true, menu, ["bot-reset"]))
  assert.equal(config.birthdayBotMessage, null)
  assert.equal(config.birthdayMessage, "Parabéns, {user}!")
})

test("aniversário da Nemu usa um anúncio separado e mantém os parabéns dos membros", async () => {
  const payloads = []
  const channel = {
    isTextBased: () => true,
    isSendable: () => true,
    send: async (payload) => payloads.push(payload),
  }
  const guild = {
    name: "Servidor",
    channels: { fetch: async () => channel },
    members: { fetch: async (id) => ({ id, displayName: "Nemu" }) },
  }
  const client = { user: { id: "999" }, guilds: { fetch: async () => guild } }
  const config = { birthdayChannelId: "channel", birthdayMessage: null, birthdayBotMessage: null }
  prisma.guildConfig.findUnique = async () => config
  prisma.birthday.findMany = async ({ where }) =>
    where.day === 5 ? [{ userId: "999" }, { userId: "111" }, { userId: "222" }] : [{ userId: "111" }]

  assert.equal(await announceBirthdays(client, "guild", 5, 2), 3)
  assert.equal(payloads.length, 2)
  assert.match(payloads[0].content, /Hoje é meu aniversário!.*Servidor/)
  assert.deepEqual(payloads[0].allowedMentions, { parse: [], users: [] })
  assert.match(payloads[1].content, /<@111>, <@222>/)
  assert.doesNotMatch(payloads[1].content, /<@999>/)

  payloads.length = 0
  config.birthdayBotMessage = "🎮 Subi de nível em {date} no {server}!"
  config.birthdayMessage = "Parabéns, {user}!"
  assert.equal(await announceBirthdays(client, "guild", 5, 2, true), 3)
  assert.deepEqual(
    payloads.map(({ content }) => content),
    [
      "[TESTE 5/2] 🎮 Subi de nível em 05/02 no Servidor!",
      "[TESTE 5/2] Parabéns, <@111>!",
      "[TESTE 5/2] Parabéns, <@222>!",
    ],
  )
  assert.ok(payloads.every(({ allowedMentions }) => allowedMentions.users.length === 0))

  payloads.length = 0
  assert.equal(await announceBirthdays(client, "guild", 6, 2), 1)
  assert.deepEqual(
    payloads.map(({ content }) => content),
    ["Parabéns, <@111>!"],
  )
})
