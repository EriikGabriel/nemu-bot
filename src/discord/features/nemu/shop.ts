import { movieDetails } from "@features/cinema/tmdb.js"
import { lockCinemaTransaction } from "@features/cinema/locks.js"
import { latestClosedSidequestChampionship } from "@features/sidequest/awards.js"
import { prisma } from "#database"
import type { Prisma } from "@database/prisma/client.js"
import { z } from "zod"

export const shopItems = {
  ticket: {
    title: "Ingresso Dourado", emoji: "🎟️", price: 300, color: 0xd8a84e,
    story: "Encontrei este ingresso atrás do projetor. A bilheteira disse que ele guarda um lugar na próxima sessão.",
    perk: "Coloque um filme na próxima votação do Cine Nemu. O servidor escolhe o vencedor.",
  },
  request: {
    title: "Pedido à Nemu", emoji: "💌", price: 600, color: 0xb288da,
    story: "Deixei um envelope na escrivaninha. Escreva o que gostaria de jogar e eu guardo a ideia no meu caderno de missões.",
    perk: "Peça um tema ou gênero para uma sidequest futura. A administração prepara as regras e escolhe a semana.",
  },
  steam: {
    title: "Gift Card Steam de R$ 100", emoji: "🎁", price: 1500, color: 0x64b4b0,
    story: "No alto da estante, escondi uma caixa com uma fita verde. Ela leva o nome de quem chegou ao topo das sidequests do ano.",
    perk: "Uma unidade da edição anual. Após o resgate, a administração combina a entrega em privado.",
  },
} as const

export type ShopKind = keyof typeof shopItems
export const shopNumber = new Intl.NumberFormat("pt-BR")
export class ShopError extends Error {}

const storedMovie = z.object({
  tmdbId: z.number().int().positive(),
  title: z.string(),
  year: z.string(),
  overview: z.string(),
  runtime: z.number().nullable(),
  posterUrl: z.string().nullable(),
  trailerUrl: z.string().nullable(),
})

export async function ticketForLineup(db: Pick<Prisma.TransactionClient, "nemuShopOrder">, guildId: string) {
  const order = await db.nemuShopOrder.findFirst({
    where: { guildId, kind: "ticket", fulfilledAt: null, pollId: null },
    select: { id: true, movie: true },
  })
  return order && { id: order.id, movie: storedMovie.parse(order.movie) }
}

export type AnnualShopPrize =
  | { state: "locked" }
  | { state: "available"; edition: string }
  | { state: "claimed" }

export async function annualShopPrize(guildId: string, userId: string): Promise<AnnualShopPrize> {
  const award = await latestClosedSidequestChampionship(guildId)
  if (!award || award.winners[0] !== userId) return { state: "locked" }
  const used = await prisma.nemuShopOrder.findUnique({
    where: { guildId_awardPeriod: { guildId, awardPeriod: award.period } },
    select: { id: true },
  })
  return used ? { state: "claimed" } : { state: "available", edition: award.period }
}

export async function redeemShopItem(input: {
  id: string; guildId: string; userId: string; kind: ShopKind; detail?: string; edition?: string
}) {
  const { id, guildId, userId, kind } = input
  const { price } = shopItems[kind]
  const matchingOrder = { id, guildId, userId, kind }
  const existing = await prisma.nemuShopOrder.findFirst({ where: matchingOrder })
  if (existing) return existing

  let awardPeriod: string | undefined
  let detail: string | undefined
  let movie: Awaited<ReturnType<typeof movieDetails>> | undefined
  if (kind === "steam") {
    const prize = await annualShopPrize(guildId, userId)
    if (prize.state !== "available" || input.edition !== prize.edition) throw new ShopError("O presente desta edição não está disponível para você.")
    awardPeriod = prize.edition
  } else if (kind === "request") {
    detail = input.detail?.trim()
    if (!detail || detail.length > 350) throw new ShopError("Escreva um tema ou ideia de até 350 caracteres.")
  } else {
    const raw = input.detail?.trim() ?? ""
    const movieId = /^(?:https:\/\/(?:www\.)?themoviedb\.org\/movie\/)?([1-9]\d{0,9})(?:-[\w%-]+)?\/?(?:\?[^\s]*)?$/u.exec(raw)?.[1]
    if (!movieId || Number(movieId) > 2147483647) throw new ShopError("Informe o número do filme no TMDB ou o link da página do filme.")
    if (!(await prisma.cinemaSettings.findUnique({ where: { guildId }, select: { guildId: true } }))) {
      throw new ShopError("O Cine Nemu precisa estar configurado para receber um Ingresso Dourado.")
    }
    try {
      movie = await movieDetails(Number(movieId))
    } catch {
      throw new ShopError("Não consegui validar esse filme no TMDB. Confira o link ou ID e tente novamente.")
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      if (kind === "ticket") {
        // Use the cinema's per-server lock so opening a ballot and reserving its ticket have a defined order.
        await lockCinemaTransaction(tx, guildId)
      }
      const order = await tx.nemuShopOrder.create({
        data: { id, guildId, userId, kind, price, detail, movie, awardPeriod },
      })
      const debit = await tx.nemuPointsBalance.updateMany({
        where: { guildId, userId, balance: { gte: BigInt(price) } },
        data: { balance: { decrement: BigInt(price) } },
      })
      if (!debit.count) throw new ShopError(`Você precisa de ${shopNumber.format(price)} Nemu Points disponíveis para este resgate.`)
      return order
    })
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") throw error
    const order = await prisma.nemuShopOrder.findFirst({ where: matchingOrder })
    if (order) return order
    if (kind === "ticket") throw new ShopError("Já há um Ingresso Dourado aguardando a conclusão de uma votação neste servidor.")
    if (kind === "steam") throw new ShopError("O presente desta edição já foi resgatado.")
    throw error
  }
}
