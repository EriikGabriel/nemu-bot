import assert from "node:assert/strict"
import { test } from "node:test"
import {
  ApplicationCommandType,
  CategoryChannel,
  Collection,
  MessageFlags,
  PermissionFlagsBits,
  PermissionsBitField,
  VoiceChannel,
} from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
await import("../build/discord/commands/dev/command.js")
const { handleDevInteraction } = await import("../build/discord/events/dev/controls.js")
const { prisma } = await import("../build/database/index.js")
const { settleChannel, cancelDeletion } = await import("../build/discord/features/tempvoice/roomLifecycle.js")
const { ConstaticApp } = await import(new URL("./app.js", import.meta.resolve("@constatic/base")))
const commands = ConstaticApp.getInstance().commands
commands.build()

function run(name, options, overrides = {}) {
  const runner = commands.getHandler(ApplicationCommandType.ChatInput, "dev", name).at(-1)
  return runner({
    user: { id: "owner" },
    options: { getString: (key) => options[key] ?? null },
    ...overrides,
  })
}

test("binary exibe o texto original e os bytes UTF-8 em um cartão privado sem botões", async () => {
  let result
  await run("binary", { texto: "Aé🎮" }, { reply: async (payload) => { result = payload } })
  assert.equal(result.flags, MessageFlags.Ephemeral)
  assert.equal(result.embeds[0].toJSON().description, [
    "**Texto original**",
    "Aé🎮",
    "",
    "**Binário**",
    "```text\n01000001 11000011 10101001 11110000 10011111 10001110 10101110\n```",
  ].join("\n"))
  assert.deepEqual(result.allowedMentions, { parse: [] })
  assert.equal(result.components, undefined)
  await run("binary", { texto: "é".repeat(111) }, { reply: async (payload) => { result = payload } })
  assert.match(result.content, /220 bytes/)
  assert.equal(result.flags, MessageFlags.Ephemeral)
})

test("hello-world abre o seletor e atualiza o exemplo escolhido", async () => {
  let result
  await run("hello-world", {}, { reply: async (payload) => { result = payload } })
  const select = result.components[0].toJSON().components[0]
  assert.ok(select.options.some(({ value }) => value === "cobol"))
  assert.ok(select.options.some(({ value }) => value === "brainfuck"))
  assert.equal(result.flags, MessageFlags.Ephemeral)

  await handleDevInteraction({
    isButton: () => false,
    isStringSelectMenu: () => true,
    customId: select.custom_id,
    user: { id: "owner" },
    values: ["rust"],
    update: async (payload) => { result = payload },
  })
  assert.match(result.embeds[0].toJSON().description, /println!\("Hello, world!"\)/)
  assert.equal(result.embeds[0].toJSON().fields[1].value, "`rustc hello.rs -o hello && ./hello`")
  assert.equal(result.components.length, 1)
  await run("hello-world", { linguagem: "python" }, { reply: async (payload) => { result = payload } })
  assert.match(result.embeds[0].toJSON().description, /print\("Hello, world!"\)/)
})

test("pair só cria e move após confirmação e desfaz a sala se a transferência falhar", async (t) => {
  let record
  const system = { id: "system", name: "Dev", categoryId: "category", deleteDelay: 0 }
  const permissions = new PermissionsBitField([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect])
  const category = Object.create(CategoryChannel.prototype, {
    permissionsFor: { value: () => permissions },
  })
  const guild = {
    id: "guild",
    maximumBitrate: 96000,
    roles: { cache: new Collection() },
    voiceStates: { cache: new Collection() },
    client: {
      user: { id: "bot", displayAvatarURL: () => "https://cdn.discordapp.com/embed/avatars/0.png" },
      rest: { patch: async () => {} },
    },
  }
  const member = { id: "owner", guild, user: { bot: false } }
  const members = new Collection()
  let moveFails = false
  member.voice = {
    channelId: "lobby",
    setChannel: t.mock.fn(async (channel) => {
      if (moveFails) throw new Error("Transferência indisponível")
      member.voice.channelId = channel.id
      members.set(member.id, member)
    }),
  }
  guild.voiceStates.cache.set(member.id, member.voice)
  const remove = t.mock.fn(async () => {})
  const send = t.mock.fn(async (payload) => {
    const card = JSON.stringify(payload.components.map((component) => component.toJSON()))
    assert.match(card, /Aprender Rust/)
    assert.match(card, /Compilar uma CLI/)
    assert.match(card, /tv-public\/voice\/access/)
    assert.deepEqual(payload.allowedMentions, { parse: [] })
    return { id: "panel" }
  })
  const voice = Object.create(VoiceChannel.prototype, {
    id: { value: "voice" },
    guild: { value: guild },
    client: { value: guild.client },
    members: { value: members },
    delete: { value: remove },
    send: { value: send },
  })
  t.after(() => cancelDeletion(voice.id))

  const create = t.mock.fn(async (options) => {
    assert.equal(options.name, "💻 Pair · Aprender Rust")
    assert.equal(options.parent, "category")
    return voice
  })
  guild.channels = { create, fetch: async (id) => id === "category" ? category : voice }
  guild.members = { fetch: async () => member }
  prisma.tempVoiceSystem.findMany = async () => [system]
  prisma.tempVoiceChannel.findFirst = async () => record
  prisma.tempVoiceChannel.findUnique = async () => record
  prisma.tempVoiceChannel.create = async ({ data }) => {
    record = { ...data, system, createdAt: new Date(), lastActiveAt: new Date(), panelMessageId: null }
    return record
  }
  prisma.tempVoiceChannel.updateMany = async ({ data }) => {
    Object.assign(record, data)
    return { count: 1 }
  }
  prisma.tempVoiceChannel.update = async ({ data }) => Object.assign(record, data)
  prisma.tempVoiceChannel.deleteMany = async () => { record = null }

  function request(choice, beforeChoice = () => {}) {
    const replies = []
    return run("pair", { tema: "Aprender Rust", objetivo: "Compilar uma CLI" }, {
      guild,
      deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
      reply: async (payload) => replies.push(payload),
      editReply: async (payload) => {
        replies.push(payload)
        return {
          awaitMessageComponent: async ({ filter }) => {
            assert.deepEqual(
              payload.components[0].toJSON().components.map(({ label }) => label),
              ["Confirmar e entrar", "Cancelar"],
            )
            assert.equal(filter({ customId: "dev-pair/confirm", user: { id: "stranger" } }), false)
            beforeChoice()
            if (!choice) throw Object.assign(new Error("time"), { code: "InteractionCollectorError" })
            const click = {
              customId: `dev-pair/${choice}`,
              user: { id: member.id },
              update: async (payload) => replies.push(payload),
            }
            assert.equal(filter(click), true)
            return click
          },
        }
      },
    }).then(() => replies)
  }

  const canceled = await request("cancel")
  assert.match(canceled.at(-1).content, /cancelada/)
  const expired = await request(null)
  assert.match(expired.at(-1).content, /expirou/)
  member.voice.channelId = null
  const disconnected = await request("confirm")
  assert.match(disconnected.at(-1).content, /Entre em uma call/)
  member.voice.channelId = "lobby"
  const changed = await request("confirm", () => { member.voice.channelId = "another" })
  assert.match(changed.at(-1).content, /Seu canal de voz mudou/)
  assert.equal(create.mock.callCount(), 0)
  assert.equal(member.voice.setChannel.mock.callCount(), 0)

  member.voice.channelId = "lobby"
  const accepted = await request("confirm", () => assert.equal(create.mock.callCount(), 0))
  assert.equal(create.mock.callCount(), 1)
  assert.equal(member.voice.setChannel.mock.callCount(), 1)
  assert.equal(member.voice.channelId, voice.id)
  assert.equal(send.mock.callCount(), 1)
  assert.equal(record.privacy, "HIDDEN")
  assert.match(accepted.at(-1).embeds[0].toJSON().description, /\/channels\/guild\/voice/)

  await settleChannel(voice)
  assert.ok(record.pairStartedAt instanceof Date)
  members.clear()
  await settleChannel(voice)
  await new Promise((resolve) => setTimeout(resolve, 25))
  assert.equal(remove.mock.callCount(), 1)
  assert.equal(record, null)

  member.voice.channelId = "lobby"
  moveFails = true
  t.mock.method(console, "error", () => {})
  const failed = await request("confirm")
  assert.match(failed.at(-1).content, /mover membros/)
  assert.equal(remove.mock.callCount(), 2)
  assert.equal(record, null)
})
