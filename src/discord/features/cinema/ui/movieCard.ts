import { EmbedBuilder } from "discord.js"

import type { MovieDetails } from "../tmdb.js"

export function movieCard(movie: MovieDetails) {
  const embed = new EmbedBuilder()
    .setColor(0x9b2035)
    .setTitle(`${movie.title} ${movie.year ? `(${movie.year})` : ""}`.slice(0, 256))
    .setURL(`https://www.themoviedb.org/movie/${movie.tmdbId}`)
    .setDescription(movie.overview || "Sinopse não disponível em português.")
    .addFields(
      { name: "Duração", value: movie.runtime ? `${movie.runtime} minutos` : "Não informada", inline: true },
      { name: "TMDB ID", value: String(movie.tmdbId), inline: true },
    )
    .setFooter({
      text: "Dados e imagens: TMDB. Este produto usa a API TMDB, mas não é endossado ou certificado pelo TMDB.",
    })
  if (movie.posterUrl) embed.setImage(movie.posterUrl)
  if (movie.trailerUrl)
    embed.addFields({ name: "Trailer", value: `[Assistir no YouTube](${movie.trailerUrl})` })
  return embed
}
