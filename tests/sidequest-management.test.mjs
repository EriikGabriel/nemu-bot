import assert from "node:assert/strict"
import { test } from "node:test"
import {
  ApplicationCommandType, ComponentType, DiscordjsError, DiscordjsErrorCodes, MessageFlags,
  ModalSubmitFields, PermissionFlagsBits, PermissionsBitField,
} from "discord.js"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"

const { prisma } = await import("../build/database/index.js")
const { awardOrder, closedWindow, syncSidequestAwards } = await import("../build/discord/features/sidequest/awards.js")
const { missionDate, sidequestCalendar } = await import("../build/discord/features/sidequest/catalog.js")
const { draftWeek } = await import("../build/discord/features/sidequest/missions.js")
const { calendarCard, inspectCard, missionDetailsCard } = await import("../build/discord/features/sidequest/sidequestUI.js")
const { acceptSidequest, manageSidequestMission, missionIsOpen } = await import("../build/discord/features/sidequest/sidequest.js")
const { weekWindow } = await import("../build/lib/saoPauloCalendar.js")
const { ConstaticApp } = await import(new URL("./app.js", import.meta.resolve("@constatic/base")))
await import("../build/discord/commands/sidequest/admin.js")
const commands = ConstaticApp.getInstance().commands
commands.build()

function replace(test, target, key, value) {
  const original = target[key]
  test.after(() => { target[key] = original })
  target[key] = value
}

async function runMissionCommand(action, {
  options = {}, fields = {}, isAdmin = true, canSubmit = true, expires = false,
} = {}) {
  const result = {}
  const permissions = (allowed) => new PermissionsBitField(allowed ? PermissionFlagsBits.Administrator : 0n)
  const user = { id: "admin" }
  const guild = { id: "guild" }
  const reply = (target) => async ({ content, flags }) => {
    assert.equal(flags, MessageFlags.Ephemeral)
    result[target] = content
  }
  const values = { date: "08/03/2027", slot: 1, ...options }
  await commands.onCommand({
    id: "interaction", guild, guildId: guild.id, user, memberPermissions: permissions(isAdmin),
    commandName: "sidequest-admin", commandType: ApplicationCommandType.ChatInput,
    isPrimaryEntryPointCommand: () => false, isChatInputCommand: () => true,
    options: {
      getSubcommandGroup: () => null,
      getSubcommand: () => action,
      getString: (name) => values[name] ?? null,
      getInteger: (name) => values[name] ?? null,
    },
    reply: reply("slashReply"),
    showModal: async (modal) => { result.modal = modal.toJSON() },
    awaitModalSubmit: async ({ time, filter }) => {
      assert.equal(time, 300_000)
      assert.equal(result.modal.custom_id, "sidequest/mission/interaction")
      const submission = {
        guild, guildId: guild.id, user, customId: result.modal.custom_id,
        memberPermissions: permissions(canSubmit),
        fields: new ModalSubmitFields(Object.entries(fields).map(([customId, value]) => ({
          type: ComponentType.Label,
          component: customId === "type"
            ? { customId, type: ComponentType.StringSelect, values: [value] }
            : { customId, type: ComponentType.TextInput, value },
        }))),
        reply: reply("submissionReply"),
        deferReply: async ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
        editReply: async (content) => { result.submissionReply = content },
      }
      assert.equal(filter(submission), true)
      assert.equal(filter({ ...submission, customId: "sidequest/mission/other" }), false)
      assert.equal(filter({ ...submission, user: { id: "other" } }), false)
      assert.equal(filter({ ...submission, guildId: "other" }), false)
      if (expires) throw new DiscordjsError(DiscordjsErrorCodes.InteractionCollectorError, "time")
      return submission
    },
  })
  return result
}

test("os subcomandos abrem o modal, aplicam os padrões e aceitam edição parcial e reagendamento", async (t) => {
  const overrides = new Map()
  replace(t, prisma.sidequestMissionOverride, "findMany", async ({ where }) =>
    [...overrides.values()].filter(({ week }) => where.week.in.includes(week)))
  replace(t, prisma.sidequestBoard, "findUnique", async () => null)
  replace(t, prisma, "$transaction", async (run) => run({
    sidequestMissionOverride: {
      upsert: async ({ create }) => overrides.set(create.week, create),
    },
  }))

  const created = await runMissionCommand("create", {
    fields: { title: "  Novo pedido ", objective: "Jogue um pouco", type: "time", minutes: "30" },
  })
  assert.equal(created.modal.title, "Criar missão · 08/03/2027 · Vaga 1")
  assert.deepEqual(created.modal.components.map(({ component }) => [component.custom_id, component.required]), [
    ["title", true], ["objective", true], ["type", true], ["minutes", true], ["thanks", false],
  ])
  assert.deepEqual(created.modal.components[2].component.options.map(({ value }) => value), ["time", "games", "sessions"])
  assert.match(created.submissionReply, /Missão salva/)
  const mission = overrides.get("2027-03-08").mission
  assert.deepEqual(mission, {
    title: "Novo pedido", request: "Jogue um pouco", mode: "time", minutes: 30,
    thanks: "Obrigada por me ajudar no Quartinho!",
    points: draftWeek(new Date("2027-03-08"))[0].points,
    availableOn: "2027-03-08",
  })

  const edited = await runMissionCommand("edit", { fields: { title: "Título atualizado", thanks: "" } })
  assert.ok(edited.modal.components.every(({ component }) => !component.required && !component.value))
  assert.match(edited.submissionReply, /Missão salva/)
  assert.deepEqual(overrides.get("2027-03-08").mission, { ...mission, title: "Título atualizado" })

  const moved = await runMissionCommand("edit", { options: { "new-date": "16 03 2027", points: 25 } })
  assert.match(moved.submissionReply, /15\/03\/2027/)
  assert.equal(overrides.get("2027-03-15").mission.availableOn, "2027-03-16")
  assert.equal(overrides.get("2027-03-15").mission.points, 25)
})

test("o formulário rejeita dados inválidos e falta de permissão e permite expirar sem gravar", async (t) => {
  replace(t, prisma.sidequestMissionOverride, "findMany", async () => assert.fail("O catálogo não deve ser consultado"))
  const denied = await runMissionCommand("create", { isAdmin: false })
  assert.match(denied.slashReply, /Apenas administradores/)
  assert.equal(denied.modal, undefined)
  const invalidDate = await runMissionCommand("edit", { options: { "new-date": "29/02/2027" } })
  assert.match(invalidDate.slashReply, /DD\/MM\/AAAA/)
  assert.equal(invalidDate.modal, undefined)
  assert.match((await runMissionCommand("create")).submissionReply, /Título/)
  assert.match((await runMissionCommand("edit")).submissionReply, /pelo menos um campo/)
  assert.match((await runMissionCommand("edit", { fields: { minutes: "1.5" } })).submissionReply, /inteiro de 1 a 180/)
  assert.match((await runMissionCommand("edit", { fields: { minutes: "181" } })).submissionReply, /inteiro de 1 a 180/)
  assert.match((await runMissionCommand("edit", { fields: { title: "a".repeat(76) } })).submissionReply, /75 caracteres/)
  assert.match((await runMissionCommand("edit", { canSubmit: false })).submissionReply, /Apenas administradores/)
  const expired = await runMissionCommand("edit", { expires: true })
  assert.ok(expired.modal)
  assert.equal(expired.submissionReply, undefined)
})

test("o calendário mostra toda a rotação e mescla alterações apenas do próprio servidor", async (t) => {
  const date = "2027-03-08"
  const custom = { ...draftWeek(new Date(date))[0], title: "Aniversário do Quartinho", availableOn: "2027-03-11" }
  replace(t, prisma.sidequestMissionOverride, "findMany", async ({ where }) => {
    assert.equal(where.guildId, "guild")
    return where.week.in.includes(date) ? [
      { week: date, slot: 0, mission: custom },
      { week: date, slot: 1, mission: null },
    ] : []
  })
  const pages = await Promise.all(Array.from({ length: 14 }, (_, index) => sidequestCalendar("guild", date, index + 1)))
  const weeks = pages.flatMap(({ weeks }) => weeks)
  assert.equal(weeks.length, 54)
  assert.equal(new Set(weeks.map(({ week }) => week)).size, 54)
  assert.deepEqual(weeks[0].missions.map(({ mission }) => mission?.title), [custom.title, undefined, "Elas no centro da história"])
  assert.notEqual(weeks[0].missions[0].original.title, custom.title)
  assert.equal(missionDate("2027-03-14").period, date)
  assert.equal(missionDate("14/03/2027").period, date)
  assert.equal(missionDate("29 02 2028").date, "2028-02-29")
  assert.throws(() => missionDate("2027-02-29"), /data válida/)
  assert.equal(missionIsOpen("2027-03-11", new Date("2027-03-11T02:59:59Z")), false)
  assert.equal(missionIsOpen("2027-03-11", new Date("2027-03-11T03:00:00Z")), true)
  const content = (card) => card.components[0].toJSON().components[0].content
  assert.match(content(calendarCard(pages[0])), /Semana de 08\/03\/2027/)
  assert.match(content(calendarCard(pages[0])), /Protagonista mulher/)
  assert.match(content(missionDetailsCard(date, 0, weeks[0].missions[0].original, custom)), /11\/03\/2027/)
  const board = { week: date, closesAt: new Date("2027-03-15T03:00:00Z"), missions: draftWeek(new Date(date)) }
  assert.match(content(inspectCard(board, "channel", [])), /15\/03\/2027/)
})

test("editar a semana ativa preserva os pontos e invalida somente o progresso em aberto da vaga", async (t) => {
  const { period, closesAt } = weekWindow(new Date())
  const original = { title: "Pedido", request: "Jogue um pouco", thanks: "Valeu", points: 10, minutes: 15, mode: "time" }
  let board = { id: "board", week: period, closesAt, revision: 0, missions: [original, original, original] }
  let progress = [
    { slot: 0, completedAt: new Date(), points: 10 },
    { slot: 0, completedAt: null, points: 0 },
    { slot: 1, completedAt: null, points: 0 },
  ]
  const overrides = new Map([[`${period}/0`, { week: period, slot: 0, mission: original }]])
  replace(t, prisma.sidequestMissionOverride, "findMany", async () => [...overrides.values()])
  replace(t, prisma.sidequestBoard, "findUnique", async () => board)
  replace(t, prisma, "$transaction", async (run) => run({
    sidequestMissionOverride: {
      upsert: async ({ create }) => overrides.set(`${create.week}/${create.slot}`, create),
    },
    sidequestBoard: {
      update: async ({ data }) => {
        board = { ...board, missions: data.missions, revision: board.revision + data.revision.increment }
        return board
      },
    },
    sidequestProgress: {
      deleteMany: async ({ where }) => {
        assert.equal(where.completedAt, null)
        progress = progress.filter((row) => row.slot !== where.slot || row.completedAt)
      },
    },
  }))

  const guild = { id: "guild" }
  const editorial = await manageSidequestMission(guild, period, 0, (current) => ({ ...current, title: "Novo título" }))
  assert.equal(editorial.reset, false)
  assert.equal(progress.length, 3)
  const changed = await manageSidequestMission(guild, period, 0, (current) => ({ ...current, minutes: 20 }))
  assert.equal(changed.reset, true)
  assert.equal(board.missions[0].minutes, 20)
  assert.deepEqual(progress.map(({ slot, points }) => [slot, points]), [[0, 10], [1, 0]])
  await assert.rejects(acceptSidequest("guild", board.id, "member", 0, 0), /quadro foi atualizado/)
  const next = new Date(new Date(period).getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
  const moved = await manageSidequestMission(guild, period, 0, (current) => ({ ...current, availableOn: next }), next)
  assert.equal(moved.week, next)
  assert.equal(board.missions[0], null)
  assert.equal(overrides.get(`${next}/0`).mission.title, "Novo título")
  assert.equal(progress[0].points, 10)
})

test("o fechamento premia o mensal e o top 3 anual com desempate e remove o cargo mensal vencido", async (t) => {
  const january = new Date("2028-01-01T03:15:00Z")
  assert.deepEqual(closedWindow("year", january), {
    start: new Date("2027-01-01T03:00:00Z"), end: new Date("2028-01-01T03:00:00Z"),
  })
  assert.deepEqual(awardOrder([
    { userId: "1", points: 100, missions: 5, last: new Date(100) },
    { userId: "2", points: 100, missions: 6, last: new Date(200) },
    { userId: "3", points: 100, missions: 6, last: new Date(150) },
  ]).map(({ userId }) => userId), ["3", "2", "1"])

  const awards = new Map()
  const grants = new Map()
  const rolesByUser = new Map()
  const leaderboard = (userId, points, missions) => ({ userId, _sum: { points }, _count: { slot: missions }, _max: { completedAt: new Date("2027-12-27") } })
  replace(t, prisma.sidequestProgress, "groupBy", async ({ where }) => {
    assert.equal(where.board.guildId, "guild")
    const month = where.completedAt.gte.getUTCMonth()
    if (month === 11) return [leaderboard("a", 35, 2), leaderboard("b", 50, 2)]
    if (where.completedAt.gte.getUTCFullYear() === 2027) return [
      leaderboard("a", 250, 10), leaderboard("b", 300, 15), leaderboard("c", 200, 12), leaderboard("d", 80, 4),
    ]
    return []
  })
  replace(t, prisma.sidequestAward, "findUnique", async ({ where }) => awards.get(where.guildId_period.period))
  replace(t, prisma.sidequestAward, "upsert", async ({ create }) => {
    if (!awards.has(create.period)) awards.set(create.period, create)
    return awards.get(create.period)
  })
  replace(t, prisma.sidequestRoleGrant, "findUnique", async ({ where }) => grants.get(where.guildId_place.place))
  replace(t, prisma.sidequestRoleGrant, "upsert", async ({ create }) => grants.set(create.place, create))
  replace(t, prisma.sidequestRoleGrant, "deleteMany", async ({ where }) => grants.delete(where.place))
  const guild = {
    id: "guild", channels: { cache: [] },
    roles: { fetch: async (id) => ({ id, guild, managed: false, editable: true, permissions: { bitfield: 0n } }) },
    members: { fetch: async ({ user }) => {
      const cache = rolesByUser.get(user) ?? new Set()
      rolesByUser.set(user, cache)
      return { roles: {
        cache,
        add: async (role) => cache.add(role),
        remove: async (role) => cache.delete(role),
      } }
    } },
  }
  const settings = { monthlyRoleId: "monthly", annualFirstRoleId: "gold", annualSecondRoleId: "silver", annualThirdRoleId: "bronze" }
  await syncSidequestAwards(guild, settings, january)
  assert.deepEqual([...rolesByUser.get("b")], ["monthly", "gold"])
  assert.deepEqual([...rolesByUser.get("a")], ["silver"])
  assert.deepEqual([...rolesByUser.get("c")], ["bronze"])
  assert.ok(!rolesByUser.has("d"))
  await syncSidequestAwards(guild, settings, january)
  assert.equal(awards.size, 2)
  await syncSidequestAwards(guild, settings, new Date("2028-02-01T03:15:00Z"))
  assert.deepEqual([...rolesByUser.get("b")], ["gold"])
  assert.deepEqual([...rolesByUser.get("a")], ["silver"])
  assert.equal(awards.size, 3)
})
