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
    dev: [false, ["binary", "challenge", "hello-world", "pair"]],
    festivity: [true, ["default", "panel", "set"]],
    nemu: [false, ["points", "shop"]],
    room: [false, ["panel"]],
    say: [true, ["canal", "mensagem"]],
    sidequest: [false, ["leaderboard"]],
    "sidequest-admin": [true, ["calendar", "create", "delete", "edit", "inspect", "mission", "restore", "roles", "setup"]],
    tempvoice: [true, ["join", "system", "template"]],
  }

  assert.deepEqual(commands.map(({ name }) => name).sort(), Object.keys(expected).sort())
  for (const command of commands) {
    const [restricted, options] = expected[command.name]
    assert.equal(command.default_member_permissions, restricted ? "0" : undefined, command.name)
    assert.deepEqual(command.options.map(({ name }) => name).sort(), options, command.name)
  }

  const challenge = commands.find(({ name }) => name === "dev").options.find(({ name }) => name === "challenge")
  assert.equal(challenge.type, ApplicationCommandOptionType.Subcommand)
  assert.deepEqual(challenge.options.map(({ name }) => name), ["canal", "cargo"])

  const points = commands.find(({ name }) => name === "nemu").options[0]
  assert.equal(points.type, ApplicationCommandOptionType.SubcommandGroup)
  assert.deepEqual(points.options.map(({ name }) => name), ["view", "set"])
  const shop = commands.find(({ name }) => name === "nemu").options.find(({ name }) => name === "shop")
  assert.deepEqual(shop.options.map(({ name }) => name), ["view", "orders", "deliver"])

  const sidequestAdmin = commands.find(({ name }) => name === "sidequest-admin")
  assert.ok(sidequestAdmin.options.every(({ description }) => description.endsWith(" — Apenas administradores")))
  const sidequestOptions = {
    calendar: ["year", "page"],
    create: ["date", "slot", "points", "genre", "games", "event"],
    delete: ["date", "slot"],
    edit: ["date", "slot", "points", "genre", "games", "event", "new-date"],
    inspect: [],
    mission: ["date", "slot"],
    restore: ["date", "slot"],
    roles: ["monthly", "yearly-first", "yearly-second", "yearly-third", "remove"],
    setup: ["channel"],
  }
  for (const { name, options } of sidequestAdmin.options) {
    assert.deepEqual((options ?? []).map((option) => option.name), sidequestOptions[name], name)
  }

  const tempvoice = commands.find(({ name }) => name === "tempvoice")
  for (const group of tempvoice.options) {
    assert.equal(group.type, ApplicationCommandOptionType.SubcommandGroup)
    assert.ok(group.options.every(({ type }) => type === ApplicationCommandOptionType.Subcommand))
  }
})
