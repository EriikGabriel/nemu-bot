import { prisma } from "#database"
import { lockCinemaTransaction } from "./locks.js"
import { movieDetails } from "./tmdb.js"

export async function suggestCinemaMovie(guildId: string, userId: string, tmdbId: number, note: string) {
  if (!(await prisma.cinemaSettings.findUnique({ where: { guildId } }))) {
    throw new Error("O cinema ainda não foi configurado neste servidor. Fale com a organização.")
  }
  const movie = await movieDetails(tmdbId)
  return prisma.$transaction(async (tx) => {
    await lockCinemaTransaction(tx, guildId)
    if (await tx.cinemaMovie.findUnique({ where: { guildId_tmdbId: { guildId, tmdbId } } })) {
      throw new Error("Esse filme já está na seleção da organização. Confira a próxima votação!")
    }
    const previous = await tx.cinemaSuggestion.findUnique({ where: { guildId_tmdbId: { guildId, tmdbId } } })

    if (previous)
      throw new Error(
        previous.status === "PENDING"
          ? "Esse filme já está na fila de sugestões. A organização ainda vai analisá-lo."
          : "Esse filme já foi analisado. Se quiser sugeri-lo novamente, fale com a organização.",
      )

    if ((await tx.cinemaSuggestion.count({ where: { guildId, status: "PENDING" } })) >= 50) {
      throw new Error("A fila está cheia por enquanto. Aguarde a organização analisar algumas sugestões.")
    }

    if ((await tx.cinemaSuggestion.count({ where: { guildId, userId, status: "PENDING" } })) >= 5) {
      throw new Error(
        "Você já tem cinco sugestões aguardando análise. Aguarde a organização antes de enviar outras.",
      )
    }

    return tx.cinemaSuggestion.create({
      data: { guildId, userId, note: note.trim().slice(0, 500), ...movie },
    })
  })
}

export async function reviewCinemaSuggestion(
  guildId: string,
  suggestionId: string,
  reviewerId: string,
  accept: boolean,
) {
  return prisma.$transaction(async (tx) => {
    await lockCinemaTransaction(tx, guildId)
    const suggestion = await tx.cinemaSuggestion.findUnique({ where: { id: suggestionId } })
    if (!suggestion || suggestion.guildId !== guildId)
      throw new Error("Sugestão não encontrada neste servidor.")
    if (suggestion.status !== "PENDING")
      throw new Error("Essa sugestão já foi analisada. Atualize a fila para continuar.")

    if (accept) {
      const { tmdbId, title, year, overview, runtime, posterUrl, trailerUrl } = suggestion
      const movie = { tmdbId, title, year, overview, runtime, posterUrl, trailerUrl }
      const existing = await tx.cinemaMovie.findUnique({ where: { guildId_tmdbId: { guildId, tmdbId } } })
      if (!existing && (await tx.cinemaMovie.count({ where: { guildId } })) >= 10) {
        throw new Error("A seleção já tem dez filmes. Remova um antes de aceitar esta sugestão.")
      }
      await tx.cinemaMovie.upsert({
        where: { guildId_tmdbId: { guildId, tmdbId } },
        create: { guildId, ...movie },
        update: movie,
      })
    }

    return tx.cinemaSuggestion.update({
      where: { id: suggestion.id },
      data: {
        status: accept ? "ACCEPTED" : "REJECTED",
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
      },
    })
  })
}
