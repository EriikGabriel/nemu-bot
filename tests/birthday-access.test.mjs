import "../build/constants.js"
import { test } from "node:test"
import assert from "node:assert/strict"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
const { prisma } = await import("../build/database/index.js")
const { command } = await import("../build/discord/commands/birthday/command.js")
await import("../build/discord/commands/birthday/set.js")
await import("../build/discord/commands/birthday/remove.js")

test("membro pode cadastrar e remover o próprio aniversário; alterar terceiros exige moderação", async (t) => {
  const writes = []
  prisma.birthday.findUnique = async () => null
  prisma.birthday.upsert = async ({ where }) => writes.push(where.userId)
  prisma.birthday.deleteMany = async ({ where }) => {
    writes.push(where.userId)
    return { count: 1 }
  }
  const previous = process.env.MODERATOR_ROLE_IDS
  process.env.MODERATOR_ROLE_IDS = "mod"
  t.after(() => {
    if (previous === undefined) delete process.env.MODERATOR_ROLE_IDS
    else process.env.MODERATOR_ROLE_IDS = previous
  })

  for (const name of ["set", "remove"]) {
    const run = command.modules.find((item) => item.name === name).run

    for (const [target, roles, allowed] of [
      [null, [], true],
      ["other", [], false],
      ["other", ["mod"], true],
    ]) {
      writes.length = 0
      let response
      await run({
        guild: { id: "guild" },
        user: { id: "self" },
        member: { roles },
        memberPermissions: { has: () => false },
        options: { getInteger: () => 1, getUser: () => target && { id: target } },
        reply: async (payload) => {
          response = payload
        },
      })
      assert.deepEqual(writes, allowed ? [target ?? "self"] : [])
      assert.ok(response.flags.includes("Ephemeral"))
    }
  }
})
