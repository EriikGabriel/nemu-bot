import type { Prisma } from "@database/prisma/client.js"
import { ticketForLineup } from "@features/nemu/shop.js"
import type { Guild } from "discord.js"
import { createHash } from "node:crypto"
import { prisma } from "#database"
import { lockCinemaTransaction } from "./locks.js"
import { movieDetails, type MovieDetails } from "./tmdb.js"

export async function addCinemaMovie(guild: Guild, tmdbId: number) {
  const settings = await prisma.cinemaSettings.findUnique({ where: { guildId: guild.id } })
  if (!settings) throw new Error("Configure /cinema setup primeiro.")
  const existing = await prisma.cinemaMovie.findUnique({
    where: { guildId_tmdbId: { guildId: guild.id, tmdbId } },
  })
  if (!existing && (await prisma.cinemaMovie.count({ where: { guildId: guild.id } })) >= 10)
    throw new Error("A seleção aceita até 10 filmes. Remova um com Ver seleção em /cinema panel.")
  const movie = await movieDetails(tmdbId)
  await prisma.cinemaMovie.upsert({
    where: { guildId_tmdbId: { guildId: guild.id, tmdbId } },
    create: { guildId: guild.id, ...movie },
    update: movie,
  })
  return movie
}

export async function addCinemaMovies(guildId: string, tmdbIds: number[]) {
  const ids = [...new Set(tmdbIds)]
  if (!ids.length || ids.length > 10) throw new Error("Selecione de 1 a 10 filmes para adicionar.")
  if (!(await prisma.cinemaSettings.findUnique({ where: { guildId } })))
    throw new Error("Configure /cinema setup primeiro.")
  const details = await Promise.all(ids.map(movieDetails))
  const movies = [...new Map(details.map((movie) => [movie.tmdbId, movie])).values()]
  return prisma.$transaction(async (tx) => {
    await lockCinemaTransaction(tx, guildId)
    const current = await tx.cinemaMovie.findMany({ where: { guildId }, select: { tmdbId: true } })
    const existing = new Set(current.map((movie) => movie.tmdbId))
    const additions = movies.filter((movie) => !existing.has(movie.tmdbId))

    if (current.length + additions.length > 10)
      throw new Error(
        "O lote ultrapassa o limite de 10 filmes. Selecione menos títulos ou libere espaço na seleção.",
      )

    if (additions.length)
      await tx.cinemaMovie.createMany({
        data: additions.map((movie) => ({ guildId, ...movie })),
        skipDuplicates: true,
      })

    return additions
  })
}

export async function removeCinemaMovies(guildId: string, ids: number[]) {
  return prisma.$transaction(async (tx) => {
    await lockCinemaTransaction(tx, guildId)
    const result = await tx.cinemaMovie.deleteMany({ where: { guildId, tmdbId: { in: ids } } })
    return result.count
  })
}

export function cinemaSelectionKey(
  movies: MovieDetails[],
  settings?: { channelId: string; voiceChannelId?: string | null },
  ticketId?: string,
) {
  return createHash("sha256")
    .update(
      JSON.stringify({
        ticketId,
        settings: settings
          ? { channelId: settings.channelId, voiceChannelId: settings.voiceChannelId ?? null }
          : null,
        movies: [...movies]
          .sort((a, b) => a.tmdbId - b.tmdbId)
          .map(({ tmdbId, title, year, overview, runtime, posterUrl, trailerUrl }) => ({
            tmdbId,
            title,
            year,
            overview,
            runtime,
            posterUrl,
            trailerUrl,
          })),
      }),
    )
    .digest("hex")
    .slice(0, 12)
}

export async function cinemaBallot(db: Pick<Prisma.TransactionClient, "cinemaMovie" | "nemuShopOrder">, guildId: string) {
  const [selection, ticket] = await Promise.all([
    db.cinemaMovie.findMany({ where: { guildId }, orderBy: { title: "asc" } }),
    ticketForLineup(db, guildId),
  ])
  const movies = selection.map(({ id: _id, guildId: _guildId, ...movie }) => movie)
  if (ticket && !movies.some(({ tmdbId }) => tmdbId === ticket.movie.tmdbId)) {
    if (movies.length >= 10) throw new Error("Reserve uma das 10 vagas para o Ingresso Dourado. Remova um filme da seleção pelo painel.")
    movies.push(ticket.movie)
  }
  if (movies.length < 2) throw new Error("Selecione pelo menos dois filmes com /cinema search.")
  return { movies, ticket }
}
