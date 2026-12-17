import assert from "node:assert/strict"
import { readdir } from "node:fs/promises"
import { test } from "node:test"
import { ApplicationCommandManager, ApplicationCommandOptionType } from "discord.js"
import "../build/constants.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"

test("registra comandos públicos e restritos em grupos com permissões distintas no Discord", async () => {
  const commandsDir = new URL("../build/discord/commands/", import.meta.url)
  for (const path of await readdir(commandsDir, { recursive: true })) {
    if (path.endsWith(".js")) await import(new URL(path, commandsDir))
  }

  const baseApp = new URL("./app.js", import.meta.resolve("@constatic/base"))
  const { ConstaticApp } = await import(baseApp)
  const commands = ConstaticApp.getInstance().commands.build()
    .map((command) => ApplicationCommandManager.transformCommand(command))
  const expected = {
    birthday: [false, ["channel", "icon", "list", "panel", "remove", "set", "test"]],
    cinema: [false, ["open", "panel", "search", "setup", "suggest", "suggestions"]],
    festivity: [true, ["default", "panel", "set"]],
    room: [false, ["panel"]],
    tempvoice: [true, ["join", "system", "template"]],
  }

  assert.deepEqual(commands.map(({ name }) => name).sort(), Object.keys(expected).sort())
  for (const command of commands) {
    const [restricted, options] = expected[command.name]
    assert.equal(command.default_member_permissions, restricted ? "0" : undefined, command.name)
    assert.deepEqual(command.options.map(({ name }) => name).sort(), options, command.name)
  }

  const tempvoice = commands.find(({ name }) => name === "tempvoice")
  for (const group of tempvoice.options) {
    assert.equal(group.type, ApplicationCommandOptionType.SubcommandGroup)
    assert.ok(group.options.every(({ type }) => type === ApplicationCommandOptionType.Subcommand))
  }
})
