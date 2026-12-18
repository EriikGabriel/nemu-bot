import assert from "node:assert/strict"
import { test } from "node:test"
import { ApplicationCommandType, MessageFlags, PermissionFlagsBits, PermissionsBitField } from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
const { prisma } = await import("../build/database/index.js")
const { ConstaticApp } = await import(new URL("./app.js", import.meta.resolve("@constatic/base")))
await import("../build/discord/commands/nemu/command.js")
const commands = ConstaticApp.getInstance().commands
commands.build()

function replace(t, target, key, value) {
  const original = target[key]
  t.after(() => { target[key] = original })
  target[key] = value
}

async function run(action, { admin = false, member = true, value = null, page = null, target = null } = {}) {
  const result = {}
  await commands.onCommand({
    guildId: "guild",
    user: { id: "member" },
    commandName: "nemu", commandType: ApplicationCommandType.ChatInput,
    memberPermissions: new PermissionsBitField(admin ? PermissionFlagsBits.Administrator : 0n),
    isPrimaryEntryPointCommand: () => false, isChatInputCommand: () => true,
    options: {
      getSubcommandGroup: () => "points",
      getSubcommand: () => action,
      getUser: () => target,
      getMember: () => member ? { user: target } : null,
      getInteger: (name) => name === "saldo" ? value : page,
    },
    reply: async (payload) => {
      assert.equal(payload.flags, MessageFlags.Ephemeral)
      result.reply = payload.content
    },
    deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
    editReply: async (payload) => { result.edit = payload },
  })
  return result
}

test("a consulta mostra saldo próprio e de outro usuário com ranking paginado por servidor", async (t) => {
  replace(t, prisma, "$transaction", async (execute) => execute({
    nemuPointsBalance: {
      count: async ({ where }) => {
        assert.deepEqual(where, { guildId: "guild", earned: { gt: 0n } })
        return 16
      },
      findMany: async (query) => {
        assert.equal(query.where.guildId, "guild")
        if (query.orderBy) {
          assert.equal(query.skip, 15)
          assert.equal(query.take, 15)
          assert.deepEqual(query.orderBy, [{ earned: "desc" }, { userId: "asc" }])
          return [{ earned: 310n, userId: "last" }]
        }
        assert.deepEqual(query.where.userId.in, ["member", "last"])
        return [{ balance: 10n, earned: 310n, userId: "last" }]
      },
    },
  }))
  const { edit } = await run("view", { page: 99, target: { id: "last" } })
  const { content } = edit.components[0].toJSON().components[0]
  assert.match(content, /Seu saldo\*\* · 0 Nemu Points/)
  assert.match(content, /Saldo de\*\* <@last> · 10 Nemu Points/)
  assert.match(content, /\*\*16\.\*\* <@last>/)
  assert.match(content, /310/)
  assert.match(content, /Página 2 de 2/)
  assert.deepEqual(edit.allowedMentions, { parse: [] })
})

test("somente administradores podem definir o saldo de membros do servidor", async (t) => {
  const set = t.mock.fn(async (query) => {
    assert.deepEqual(query.where, { guildId_userId: { guildId: "guild", userId: "other" } })
    assert.deepEqual(query.update, { balance: 0n })
    assert.deepEqual(query.create, { guildId: "guild", userId: "other", balance: 0n })
  })
  replace(t, prisma.nemuPointsBalance, "upsert", set)
  const target = { id: "other", bot: false }
  assert.match((await run("set", { target, value: 0 })).reply, /Apenas administradores/)
  assert.match((await run("set", { admin: true, member: false, target, value: 0 })).reply, /faz parte deste servidor/)
  assert.match((await run("set", { admin: true, target, value: -10 })).reply, /maior ou igual a zero/)
  assert.equal(set.mock.callCount(), 0)
  const { edit } = await run("set", { admin: true, target, value: 0 })
  assert.match(edit.content, /0 Nemu Points/)
  assert.equal(set.mock.callCount(), 1)
})
