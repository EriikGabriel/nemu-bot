import { z } from "zod"

const summary = z.object({
  id: z.number().int(),
  title: z.string(),
  release_date: z.string().optional().default(""),
  adult: z.boolean().optional().default(false),
})
const details = summary.extend({
  overview: z.string().optional().default(""),
  runtime: z.number().nullable().optional(),
  poster_path: z.string().nullable().optional(),
  videos: z
    .object({
      results: z.array(
        z.object({ site: z.string(), type: z.string(), key: z.string(), official: z.boolean().optional() }),
      ),
    })
    .optional(),
})

export async function tmdbRequest(path: string, params: Record<string, string> = {}) {
  const token = process.env.TMDB_READ_ACCESS_TOKEN?.trim()
  if (!token) throw new Error("Configure TMDB_READ_ACCESS_TOKEN no .env/Render para pesquisar filmes.")
  const url = new URL(`https://api.themoviedb.org/3/${path}`)
  url.searchParams.set("language", "pt-BR")
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value)
  let response: Response

  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12000),
    })
  } catch {
    throw new Error("O TMDB não respondeu. Tente novamente em alguns instantes.")
  }

  if (!response.ok)
    throw new Error(
      response.status === 401
        ? "O token de leitura TMDB foi rejeitado. Confira TMDB_READ_ACCESS_TOKEN."
        : response.status === 429
          ? "Limite do TMDB atingido. Aguarde e tente novamente."
          : "Não foi possível consultar o TMDB.",
    )

  return response.json()
}

export async function searchMovies(query: string) {
  return z
    .object({ results: z.array(summary) })
    .parse(await tmdbRequest("search/movie", { query, include_adult: "false", region: "BR" }))
    .results.filter((movie) => !movie.adult)
    .slice(0, 10)
}

export async function movieDetails(id: number) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error("ID de filme inválido.")
  const movie = details.parse(await tmdbRequest(`movie/${id}`, { append_to_response: "videos" }))
  if (movie.adult) throw new Error("Filmes adultos não são aceitos nesta seleção.")
  const trailer = movie.videos?.results.find(
    (v) => v.site === "YouTube" && v.type === "Trailer" && /^[\w-]{1,30}$/.test(v.key),
  )
  return {
    tmdbId: movie.id,
    title: movie.title.slice(0, 200),
    year: movie.release_date.slice(0, 4),
    overview: movie.overview.slice(0, 2000),
    runtime: movie.runtime ?? null,
    posterUrl:
      movie.poster_path && /^\/[\w.-]+$/.test(movie.poster_path)
        ? `https://image.tmdb.org/t/p/w500${movie.poster_path}`
        : null,
    trailerUrl: trailer ? `https://www.youtube.com/watch?v=${trailer.key}` : null,
  }
}

export type MovieDetails = Awaited<ReturnType<typeof movieDetails>>
