import { z } from "zod"
import { canonicalGameId, catalogGame } from "./igdb.js"

const dayMs = 86_400_000
const weekMs = 7 * dayMs
const epoch = Date.UTC(2026, 11, 14)

const spotlight = [
  "stardew-valley", "rocket-league", ["minecraft-java-edition", "minecraft--1"], "terraria", "hades", "fortnite",
  "warframe", "the-sims-4", "portal-2", "hollow-knight", "apex-legends", "among-us",
  "slay-the-spire", "dead-cells", "destiny-2", "fallout-4", "genshin-impact", "elden-ring",
  "sid-meiers-civilization-vi", "team-fortress-2", "no-man-s-sky", "rune-factory-4-special", "ori-and-the-will-of-the-wisps", "balatro",
  "vampire-survivors", "death-stranding", "brawlhalla", "dont-starve-together", "left-4-dead-2", "cyberpunk-2077",
  "valheim", "dota-2", "cuphead", "factorio", "titanfall-2", "outer-wilds",
  "the-witcher-3-wild-hunt", "satisfactory", "grounded", "subnautica", "disco-elysium", "tunic",
  "inscryption", "risk-of-rain-2", "brotato", "the-elder-scrolls-v-skyrim", "rivals-of-aether", "cities-skylines",
  "astroneer", "oxygen-not-included", "little-nightmares", "deep-rock-galactic", "castle-crashers", "into-the-breach",
] as const

const scoutStories = [
  { title: "Mapa amassado", request: "Achei {jogo} escrito num mapa amassado. Você pode conferir o lugar antes de eu sair?" },
  { title: "Rastro de pixels", request: "Um rastro de pixels saiu do Quartinho e terminou em {jogo}. Dá uma olhada por mim?" },
  { title: "Jogo na estante", request: "Separei {jogo} na estante. Joga um pouquinho pra eu decidir onde guardar a caixinha?" },
  { title: "Sinal na janela", request: "Minha antena tá captando um sinal de {jogo}. Você consegue passar um tempo lá pra eu confirmar de onde vem?" },
  { title: "Convite sem remetente", request: "Deixaram um convite pra {jogo} embaixo da porta. Vai lá por mim enquanto eu procuro quem escreveu?" },
  { title: "Última página", request: "Na última página do meu caderno só ficou escrito {jogo}. Me ajuda a lembrar o que eu queria ver por lá?" },
] as const

export const genres = [
  { id: 31, name: "Adventure", label: "aventura", title: "Trilha alternativa", request: "Achei uma trilha no mapa. Escolhe uma aventura e me conta até onde ela leva." },
  { id: 9, name: "Puzzle", label: "quebra-cabeça", title: "Código no bilhete", request: "Meu bilhete veio todo embaralhado. Você pode testar a cabeça num jogo de quebra-cabeça pra mim?" },
  { id: 13, name: "Simulation", label: "simulação", title: "Uma maquete viva", request: "Quero montar um cantinho novo no Quartinho. Me traz inspiração de um jogo de simulação?" },
  { id: 10, name: "Racing", label: "corrida", title: "Volta de reconhecimento", request: "Alguém desenhou uma pista no chão. Dá umas voltas em um jogo de corrida pra eu entender o caminho?" },
  { id: 15, name: "Strategy", label: "estratégia", title: "O plano da Nemu", request: "Eu movi todas as peças sem pensar. Me ajuda a recuperar a calma num jogo de estratégia?" },
  { id: 8, name: "Platformer", label: "plataforma", title: "Pulando a cerca", request: "Meu marcador ficou do outro lado. Escolhe um jogo de plataforma pra treinar esses saltos comigo." },
  { id: 12, name: "RPG", label: "RPG", title: "A mochila perdida", request: "Acho que deixei minha mochila em outro mundo. Escolhe um RPG e vai explorar por mim?" },
  { id: 14, name: "Sports", label: "esporte", title: "Treino do Quartinho", request: "Quero chamar a galera pra um treino. Experimenta um jogo de esporte e me ajuda a entrar no clima?" },
  { id: 33, name: "Arcade", label: "arcade", title: "A máquina do fliperama", request: "Achei uma ficha solta. Gasta essa primeira rodada em um jogo arcade por mim?" },
] as const

export const missionSchema = z.object({
  title: z.string(),
  request: z.string(),
  thanks: z.string(),
  points: z.number().int().positive(),
  minutes: z.number().int().positive(),
  mode: z.enum(["time", "games", "sessions"]),
  genreId: z.number().int().optional(),
  genreLabel: z.string().optional(),
  games: z.array(z.object({
    id: z.number().int(),
    title: z.string(),
    url: z.url(),
    genres: z.array(z.number().int()).default([]),
  })).optional(),
  event: z.string().optional(),
  credits: z.array(z.url()).optional(),
  availableOn: z.iso.date().optional(),
})
const missionSlot = missionSchema.nullable()
export const missionsSchema = z.tuple([missionSlot, missionSlot, missionSlot])
export type Mission = z.infer<typeof missionSchema>
export const draftSchema = missionSchema.omit({ games: true }).extend({ slugs: z.array(z.string()).readonly().optional() })
export type Draft = z.infer<typeof draftSchema>

function easter(year: number) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const l = (32 + 2 * e + 2 * Math.floor(c / 4) - h - c % 4) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return Date.UTC(year, Math.floor(n / 31) - 1, n % 31 + 1)
}

function seasonalMission(monday: Date): Draft | undefined {
  const start = monday.getTime()
  const last = new Date(start + 6 * dayMs)
  for (const year of new Set([monday.getUTCFullYear(), last.getUTCFullYear()])) {
    const special = [
      { date: Date.UTC(year, 0, 1), mission: {
        event: "Ano-Novo", title: "Duas páginas em branco", mode: "games",
        request: "Separei duas páginas pra começar o ano. Preenche cada uma com uma aventura diferente por mim?",
        genreId: 31, genreLabel: "aventura", minutes: 18,
      } },
      { date: Date.UTC(year, 2, 8), mission: {
        event: "Dia das Mulheres", title: "Quem criou esses mundos?", mode: "time",
        request: "Quero celebrar o trabalho de Maddy Thorson em Celeste e de Karla Zimonja em Gone Home. Visita um desses mundos por mim?",
        slugs: ["celeste", "gone-home"], minutes: 20,
        credits: ["https://www.celestegame.com/", "https://www.mobygames.com/game/61647/gone-home/credits/windows/"],
      } },
      { date: easter(year), mission: {
        event: "Páscoa", title: "Pegadas até o esconderijo", mode: "sessions",
        request: "Escondi as pistas em duas visitas. Escolhe um jogo de aventura e volta mais tarde pra procurar a segunda.",
        genreId: 31, genreLabel: "aventura", minutes: 18,
      } },
      { date: Date.UTC(year, 7, 29), mission: {
        event: "Dia do Gamer", title: "Duas fichas no bolso", mode: "games",
        request: "Eu trouxe duas fichas! Escolhe dois jogos arcade diferentes e dá uma rodada em cada um por mim.",
        genreId: 33, genreLabel: "arcade", minutes: 18,
      } },
      { date: Date.UTC(year, 11, 25), mission: {
        event: "Natal", title: "A encomenda de Natal", mode: "time",
        request: "Os presentes chegaram fora de ordem. Passa um tempinho em Overcooked! 2 ou Unrailed! pra me inspirar com a arrumação?",
        slugs: ["overcooked-2", "unrailed"], minutes: 20,
      } },
    ] as const
    const event = special.find(({ date }) => date >= start && date <= last.getTime())
    if (event) {
      const mission = event.mission
      return {
        ...mission, points: 30,
        thanks: "Obrigada por dividir essa data comigo. Vou guardar a lembrança aqui no Quartinho.",
        credits: "credits" in mission ? [...mission.credits] : undefined,
      }
    }
  }
  return undefined
}

export function draftWeek(monday: Date): [Draft, Draft, Draft] {
  const weeks = Math.floor((monday.getTime() - epoch) / weekMs)
  const index = ((weeks % spotlight.length) + spotlight.length) % spotlight.length
  const genre = genres[index % genres.length]
  const expedition = genres[(index + 4) % genres.length]
  const variation = Math.floor(index / genres.length)
  const twoGames = index % 2 === 0
  const game = spotlight[index]
  return [
    {
      ...scoutStories[index % scoutStories.length], mode: "time", minutes: 15 + variation, points: 10,
      slugs: typeof game === "string" ? [game] : game,
      thanks: "Voltou com a primeira pista! Obrigada por checar o mapa pra mim.",
    },
    {
      title: genre.title, request: genre.request, mode: "time", genreId: genre.id, genreLabel: genre.label,
      minutes: 25 + 2 * variation, points: 20,
      thanks: "Gostei que você escolheu seu próprio caminho. Tá anotado no meu caderno!",
    },
    seasonalMission(monday) ?? {
      title: twoGames ? "Duas coordenadas" : "Ida e volta", mode: twoGames ? "games" : "sessions",
      genreId: expedition.id, genreLabel: expedition.label, minutes: 10 + variation, points: 30,
      request: twoGames
        ? "Sobrou uma pista que aponta pra dois lugares. Experimenta dois jogos diferentes da categoria marcada pra mim?"
        : "Quero conferir esse caminho com calma. Escolhe um jogo da categoria marcada e volta pra uma segunda sessão depois.",
      thanks: "Agora as duas partes da anotação fazem sentido. Valeu por voltar comigo!",
    },
  ]
}

export async function resolveMission({ slugs, ...mission }: Draft) {
  if (!slugs) return mission
  const games = await Promise.all(slugs.map(async (slug) => {
    const game = await catalogGame(slug)
    if (!game) throw new Error(`O jogo ${slug} ainda não foi confirmado no IGDB.`)
    return {
      id: canonicalGameId(game), title: game.name, genres: game.genres,
      url: game.url ?? `https://www.igdb.com/games/${game.slug}`,
    }
  }))
  return { ...mission, request: mission.request.replace("{jogo}", () => games.map(({ title }) => title).join(" ou ")), games }
}

export async function createMissions(monday: Date, overrides: ReadonlyMap<number, Draft | null> = new Map()) {
  const missions = await Promise.all(draftWeek(monday).map((original, slot) => {
    const draft = overrides.has(slot) ? overrides.get(slot) : original
    return draft ? resolveMission(draft) : null
  }))
  return missionsSchema.parse(missions)
}
