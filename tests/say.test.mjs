import assert from "node:assert/strict"
import { test } from "node:test"
import { ApplicationCommandType, MessageFlags, PermissionFlagsBits, PermissionsBitField } from "discord.js"

const { ConstaticApp } = await import(new URL("./app.js", import.meta.resolve("@constatic/base")))
await import("../build/discord/commands/say/command.js")
const commands = ConstaticApp.getInstance().commands
commands.build()

async function runSay({ administrator = true, guildId = "guild", targetGuildId = "guild", content = "Olá, Quartinho!", sendable = true } = {}) {
  const calls = {}
  await commands.onCommand({
    id: "interaction",
    commandName: "say", commandType: ApplicationCommandType.ChatInput,
    isPrimaryEntryPointCommand: () => false, isChatInputCommand: () => true,
    memberPermissions: new PermissionsBitField(administrator ? PermissionFlagsBits.Administrator : 0n),
    guild: guildId && { id: guildId, channels: { fetch: async (id) => {
      calls.fetched = id
      return {
        guildId: targetGuildId,
        isSendable: () => sendable,
        send: async (payload) => {
          calls.sent = payload
          return { url: "https://discord.com/channels/guild/channel/message" }
        },
      }
    } } },
    options: {
      getSubcommandGroup: () => null, getSubcommand: () => null,
      getChannel: () => ({ id: "channel" }),
      getString: () => content,
    },
    reply: async (payload) => { calls.reply = payload },
    deferReply: async (payload) => { calls.deferred = payload },
    editReply: async (payload) => { calls.edit = payload },
  })
  return calls
}

test("/say publica no canal escolhido com confirmação privada e menções sem notificações", async () => {
  const content = "  **Olá** @everyone\nAté já!  "
  const calls = await runSay({ content })
  assert.equal(calls.fetched, "channel")
  assert.equal(calls.deferred.flags, MessageFlags.Ephemeral)
  assert.deepEqual(calls.sent, { content, allowedMentions: { parse: [] }, nonce: "interaction", enforceNonce: true })
  assert.match(calls.edit.content, /Abrir mensagem/)
})

test("/say recusa usuários sem permissão, DMs, texto inválido e canais incompatíveis", async () => {
  for (const options of [{ administrator: false }, { guildId: null }, { content: " " }, { content: "a".repeat(2001) }]) {
    const calls = await runSay(options)
    assert.equal(calls.reply.flags, MessageFlags.Ephemeral)
    assert.equal(calls.fetched, undefined)
  }
  for (const options of [{ targetGuildId: "other" }, { sendable: false }]) {
    const calls = await runSay(options)
    assert.match(calls.edit, /canal deste servidor/)
    assert.equal(calls.sent, undefined)
  }
})
