import assert from "node:assert/strict"
import { access } from "node:fs/promises"
import { test } from "node:test"

process.env.DATABASE_URL ||= "postgresql://test:test@localhost/test"
const { prisma } = await import("../build/database/index.js")
const { annualShopPrize, redeemShopItem } = await import("../build/discord/features/nemu/shop.js")
const { shopCard } = await import("../build/discord/features/nemu/shopUI.js")
const { cinemaBallot } = await import("../build/discord/features/cinema/selection.js")

function replace(t, target, key, value) {
  const original = target[key]
  t.after(() => { target[key] = original })
  target[key] = value
}

test("a vitrine mostra a caixa lacrada e só revela o prêmio à pessoa campeã", async () => {
  const view = shopCard("user", 599n, { state: "locked" })
  assert.equal(view.components.length, 4)
  assert.equal(view.components[1].toJSON().components.at(-1).components[0].disabled, false)
  assert.equal(view.components[2].toJSON().components.at(-1).components[0].label, "Falta 1 ponto")
  const mystery = view.components[3].toJSON()
  assert.equal(mystery.components.at(-1).components[0].disabled, true)
  assert.match(JSON.stringify(mystery), /Caixa da Última Página/)
  assert.match(JSON.stringify(mystery), /primeiro no ranking anual/)
  assert.doesNotMatch(JSON.stringify(view), /gift card|steam|1\.500|R\$ 100/i)
  const champion = shopCard("user", 1500n, { state: "available", edition: "year:2026-01-01" })
  assert.equal(champion.components.length, 4)
  assert.match(JSON.stringify(champion.components[3].toJSON()), /1\.500 Nemu Points/)
  assert.match(JSON.stringify(champion.components[3].toJSON()), /Gift Card Steam/)
  assert.equal(shopCard("user", 0n, { state: "claimed" }).components.length, 3)
  await Promise.all(champion.files.map(({ attachment }) => access(attachment)))
})

test("somente a campeã anual pode resgatar o presente e repetir a confirmação não debita de novo", async (t) => {
  const period = `year:${new Date().getUTCFullYear() - 1}-01-01`
  const orders = new Map()
  let balance = 1510n
  replace(t, prisma.sidequestSettings, "findUnique", async ({ where }) => where.guildId === "guild" ? where : null)
  replace(t, prisma.sidequestAward, "findUnique", async () => ({ period, winners: ["champion", "runner-up"] }))
  replace(t, prisma.nemuShopOrder, "findFirst", async ({ where }) => orders.get(where.id))
  replace(t, prisma.nemuShopOrder, "findUnique", async () => orders.values().next().value)
  replace(t, prisma, "$transaction", async (run) => run({
    nemuShopOrder: { create: async ({ data }) => {
      orders.set(data.id, data)
      return data
    } },
    nemuPointsBalance: { updateMany: async ({ where, data }) => {
      assert.deepEqual(where, { guildId: "guild", userId: "champion", balance: { gte: 1500n } })
      assert.deepEqual(data, { balance: { decrement: 1500n } })
      balance -= data.balance.decrement
      return { count: 1 }
    } },
  }))

  const purchase = { id: "order", guildId: "guild", kind: "steam", edition: period }
  assert.deepEqual(await annualShopPrize("guild", "runner-up"), { state: "locked" })
  assert.deepEqual(await annualShopPrize("guild", "champion"), { state: "available", edition: period })
  await assert.rejects(redeemShopItem({ ...purchase, userId: "runner-up" }), /não está disponível/)
  await assert.rejects(redeemShopItem({ ...purchase, userId: "champion", edition: "year:2000-01-01" }), /não está disponível/)
  const redeemed = await redeemShopItem({ ...purchase, userId: "champion" })
  assert.equal(redeemed.awardPeriod, period)
  assert.equal(balance, 10n)
  assert.equal(await redeemShopItem({ ...purchase, userId: "champion" }), redeemed)
  assert.deepEqual(await annualShopPrize("guild", "champion"), { state: "claimed" })
  await assert.rejects(redeemShopItem({ ...purchase, id: "another", userId: "champion" }), /não está disponível/)
  assert.equal(balance, 10n)
})

test("o filme reservado entra na votação uma vez e a seleção cheia precisa abrir espaço", async () => {
  const movie = { tmdbId: 80, title: "Bilhete", year: "2001", overview: "", runtime: null, posterUrl: null, trailerUrl: null }
  let selection = [{ ...movie, tmdbId: 1 }]
  const db = {
    cinemaMovie: { findMany: async () => selection },
    nemuShopOrder: { findFirst: async ({ where }) => {
      assert.deepEqual(where, { guildId: "guild", kind: "ticket", fulfilledAt: null, pollId: null })
      return { id: "ticket", movie }
    } },
  }
  assert.deepEqual((await cinemaBallot(db, "guild")).movies.map(({ tmdbId }) => tmdbId), [1, 80])
  selection.push(movie)
  assert.equal((await cinemaBallot(db, "guild")).movies.length, 2)
  selection = Array.from({ length: 10 }, (_, index) => ({ ...movie, tmdbId: index + 1 }))
  await assert.rejects(cinemaBallot(db, "guild"), /Reserve uma das 10 vagas/)
})
