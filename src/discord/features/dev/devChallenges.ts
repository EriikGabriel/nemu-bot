import { isDeepStrictEqual } from "node:util"
import { z } from "zod"
import { challengeVariants, parts } from "./devChallengeVariants.js"

export const choiceLetters = ["A", "B", "C", "D"] as const
export const stageLabels = ["Abertura", "Investigação", "Especialista"] as const
export const answerLimit = 500

const check = z.object({ value: z.json(), points: z.number().int().positive() })
const question = z.object({
  title: z.string(),
  prompt: z.string(),
  explanation: z.string(),
  answer: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("choice"),
      value: z.enum(choiceLetters),
      options: z.tuple([z.string(), z.string(), z.string(), z.string()]),
    }),
    z.object({ type: z.literal("parts"), checks: z.record(z.string(), check) }),
  ]),
})

export const devChallenge = z.object({
  kind: z.literal("dev-quiz"),
  revision: z.literal(3),
  title: z.string(),
  stages: z.tuple([question, question, question]),
})

export type DevChallenge = z.infer<typeof devChallenge>
export type DevStage = DevChallenge["stages"][number]
const catalog: DevChallenge[] = [
  {
    kind: "dev-quiz",
    revision: 3,
    title: "Checkpoint fantasma",
    stages: [
      parts(
        "O replay chegou duas vezes",
        "O placar começa em 10. Cada ID conta uma vez, e vale o primeiro evento que chegou com aquele ID. A sequência é `a:+3, b:-4, a:+9, c:+1, b:-2`. Informe o `placar` final, a quantidade de eventos `aplicados` e a lista de IDs `ignorados` em ordem.",
        { placar: { value: 10, points: 2 }, aplicados: { value: 3, points: 1 }, ignorados: { value: ["a", "b"], points: 2 } },
        "Só a, b e c da primeira ocorrência contam. A soma é 10 + 3 − 4 + 1.",
      ),
      parts(
        "Salvamento em lote",
        "Dois jogadores começam com 20 moedas cada. Ana transfere 7 para Bia; Bia compra um item por 8; Ana tenta comprar por 15; Bia transfere 4 para Ana. Uma compra sem saldo falha inteira. Informe os saldos `ana` e `bia`, o total `gasto` e o número de operações `recusadas`.",
        { ana: { value: 17, points: 3 }, bia: { value: 15, points: 3 }, gasto: { value: 8, points: 2 }, recusadas: { value: 1, points: 2 } },
        "A primeira transferência deixa 13 e 27. Só Bia consegue comprar. A devolução de 4 deixa Ana com 17 e Bia com 15.",
      ),
      parts(
        "Voltar ao savepoint",
        "O inventário inicial tem 2 gelos e 4 fogos. Dentro da transação, adicione 1 gelo e crie o savepoint S. Depois remova 3 fogos, adicione 2 gelo e execute rollback até S. Por fim adicione 2 fogos e confirme a transação. Informe `gelo`, `fogo`, o `total` final, quantas operações foram `desfeitas` pelo rollback e quantas alterações foram `confirmadas`.",
        { gelo: { value: 3, points: 3 }, fogo: { value: 6, points: 3 }, total: { value: 9, points: 3 }, desfeitas: { value: 2, points: 3 }, confirmadas: { value: 2, points: 3 } },
        "O rollback desfaz as duas mudanças após S. O gelo adicionado antes de S e os fogos adicionados depois do rollback são confirmados.",
      ),
    ],
  },
  {
    kind: "dev-quiz",
    revision: 3,
    title: "Patch de meia-noite",
    stages: [
      parts(
        "Duas branches, um ponto comum",
        "O histórico é `A → B → C` em main e `A → B → D → E` em feature. Informe o ancestral comum mais recente em `base`, os commits exclusivos de `main` e os de `feature`, do mais antigo ao mais novo.",
        { base: { value: "B", points: 1 }, main: { value: ["C"], points: 2 }, feature: { value: ["D", "E"], points: 2 } },
        "As duas branches compartilham A e B. C só existe em main, e D e E só existem em feature.",
      ),
      parts(
        "Leia o diff sem rodar o jogo",
        "Comece com `tempo=30`, `vidas=3` e `modo=treino`. Patch A ajusta tempo para 45 e adiciona chat=true. Patch B muda vidas para 2 e remove modo. Patch C muda tempo para 40 e remove chat. Informe `tempo`, `vidas`, `chaves` restantes em ordem alfabética e o total de `remocoes`.",
        { tempo: { value: 40, points: 3 }, vidas: { value: 2, points: 2 }, chaves: { value: ["tempo", "vidas"], points: 3 }, remocoes: { value: 2, points: 2 } },
        "O último ajuste de tempo prevalece. As remoções são modo e chat. Alterar um valor não remove a chave.",
      ),
      parts(
        "Reconcilie o changelog",
        "Some as mudanças de cada commit, sem executar código. O patch começa com 100 de vida e 12 de dano. A: +20 vida; B: +4 dano; C: −10 vida; D: −2 dano. Aplique A, B e C, reverta apenas B com uma operação inversa, aplique D e reaplique o efeito de B. Informe `vida`, `dano`, quantas `operacoes` executou, a variação `deltaVida` e `deltaDano`.",
        { vida: { value: 110, points: 3 }, dano: { value: 14, points: 3 }, operacoes: { value: 6, points: 3 }, deltaVida: { value: 10, points: 3 }, deltaDano: { value: 2, points: 3 } },
        "A e C somam +10 de vida. B entra, é desfeito e volta; com D, o efeito líquido no dano é +2.",
      ),
    ],
  },
  {
    kind: "dev-quiz",
    revision: 3,
    title: "A vitrine congelou",
    stages: [
      {
        title: "Expiração no limite",
        prompt: "Um cache é carregado em t=5 e expira em 10 segundos. Ler um item não renova o prazo. Às vezes o servidor muda o dado, mas o cache só busca de novo quando já expirou. Em t=14 houve leitura e em t=15 houve outra. Qual é o resultado?",
        answer: { type: "choice", value: "C", options: ["As duas leituras buscam do servidor", "As duas leituras usam o cache", "Em 14 usa cache; em 15 busca do servidor", "Em 14 busca do servidor; em 15 usa cache"] },
        explanation: "O valor fica válido até antes de t=15. A leitura em 14 não altera o prazo.",
      },
      parts(
        "Cache de duas entradas",
        "Cache de capacidade 2 com LRU. Leituras tornam o item mais recente; em caso de falta, carregue-o e remova o menos recente se estiver cheio. Comece vazio e leia `A, B, A, C, B, B`. Informe `acertos`, `faltas`, itens `removidos` em ordem e `final` do menos recente ao mais recente.",
        { acertos: { value: 2, points: 2 }, faltas: { value: 4, points: 2 }, removidos: { value: ["B", "A"], points: 3 }, final: { value: ["C", "B"], points: 3 } },
        "O segundo A e o último B são acertos. Carregar C remove B; carregar B de novo remove A.",
      ),
      parts(
        "TTL com invalidação",
        "O servidor começa em v1. Toda busca válida por 10 s carrega o valor atual. Faça: leitura t=0, servidor muda para v2 em 3, leitura em 8, invalide em 9, leitura em 9, servidor muda para v3 em 15, leitura em 18, leitura em 19, invalide em 21 e leitura em 22. Validade termina exatamente no prazo. Envie `valores` de todas as leituras, os tempos das `buscas`, quantos `acertos` houve, `ultimoPrazo` e `versaoFinal`.",
        { valores: { value: ["v1", "v1", "v2", "v2", "v3", "v3"], points: 4 }, buscas: { value: [0, 9, 19, 22], points: 4 }, acertos: { value: 2, points: 2 }, ultimoPrazo: { value: 32, points: 3 }, versaoFinal: { value: "v3", points: 2 } },
        "Houve acerto em 8 e 18. A busca em 9 venceu em 19; a invalidação em 21 causou nova busca em 22.",
      ),
    ],
  },
  {
    kind: "dev-quiz",
    revision: 3,
    title: "Banco da guilda",
    stages: [
      parts(
        "Votos nulos no relatório",
        "Uma consulta usa LEFT JOIN entre membros e votos. Ana tem dois votos, Bia tem um e Caio não tem votos. A chave id de voto é nula só na linha de Caio. Na tabela resultante, informe `linhas` para COUNT(*), `votos` para COUNT(voto.id) e `membros` para COUNT(DISTINCT membro.id).",
        { linhas: { value: 4, points: 2 }, votos: { value: 3, points: 2 }, membros: { value: 3, points: 1 } },
        "A junção preserva uma linha para Caio. COUNT(voto.id) ignora a chave nula.",
      ),
      parts(
        "Seleção só com partidas válidas",
        "A tabela `partidas` contém `(nome,pontos,status)`.\n\n```text\nAna 4 ok | Ana 6 ok | Bia 9 ok | Bia 9 cancelada\nCaio 7 ok | Caio 5 ok | Duda 10 ok\n```\n```sql\nSELECT nome, SUM(pontos) AS total FROM partidas\nWHERE status = 'ok' GROUP BY nome\nHAVING SUM(pontos) >= 10\nORDER BY total DESC, nome DESC LIMIT 2;\n```\nInforme `nomes`, `totais` da saída, `validas` antes do GROUP BY e `elegiveis` antes do LIMIT.",
        { nomes: { value: ["Caio", "Duda"], points: 3 }, totais: { value: [12, 10], points: 3 }, validas: { value: 6, points: 2 }, elegiveis: { value: 3, points: 2 } },
        "Caio tem 12. Duda e Ana têm 10, e Duda vem antes na ordem decrescente por nome. Bia soma apenas 9.",
      ),
      parts(
        "Convites com restrição única",
        "A tabela admite um único convite por par (sala, pessoa). INSERT duplicado é ignorado. DELETE pelo par só remove se existir. Comece vazia e execute: inserir (A,Bia), inserir (A,Caio), inserir (B,Bia), inserir (A,Bia), excluir (A,Bia), excluir (B,Caio), inserir (A,Bia), excluir (A,Caio). Informe `inseridos` e `removidos` como contagens, `ignorados` para operações sem efeito e os arrays `salaA` e `salaB` em ordem alfabética.",
        { inseridos: { value: 4, points: 3 }, removidos: { value: 2, points: 3 }, ignorados: { value: 2, points: 3 }, salaA: { value: ["Bia"], points: 3 }, salaB: { value: ["Bia"], points: 3 } },
        "O quarto INSERT é duplicado e a exclusão de (B,Caio) não encontra linha. A exclusão inicial de (A,Bia) permite inseri-lo de novo.",
      ),
    ],
  },
  {
    kind: "dev-quiz",
    revision: 3,
    title: "Fila do chefão",
    stages: [
      {
        title: "O que a fila reexecuta?",
        prompt: "A fila começa em ordem A, B, C. A falha e volta para o fim. B é concluído. Antes que o worker peça o próximo item, chega D. Qual é a fila agora?",
        answer: { type: "choice", value: "B", options: ["A, C, D", "C, A, D", "D, C, A", "C, D, A"] },
        explanation: "A foi enfileirado depois de C e antes da chegada de D. B já saiu.",
      },
      parts(
        "Trabalhos com dois workers",
        "Duas máquinas livres em t=0 processam A, B, C e D pela ordem de chegada. Os tempos são A=6, B=3, C=4, D=2. A máquina livre pega o primeiro trabalho da fila. Informe `inicioC`, `inicioD`, `fim` da fila e a `ordem` de conclusão.",
        { inicioC: { value: 3, points: 2 }, inicioD: { value: 6, points: 2 }, fim: { value: 8, points: 3 }, ordem: { value: ["B", "A", "C", "D"], points: 3 } },
        "B libera sua máquina em 3 e C termina em 7. A libera a outra em 6 para D, que termina em 8.",
      ),
      parts(
        "Uma única retentativa",
        "Um worker pega a fila A, B, C. Cada tentativa dura 2 s. A falha na primeira tentativa e passa na segunda; B passa de primeira; C falha sempre. Ao falhar na primeira tentativa, o item volta ao fim. A segunda falha encerra o item. Comece em t=0. Informe a `ordem` das tentativas como IDs repetidos quando necessário, `aprovados` e `reprovados` em ordem, o `fim` em segundos e a contagem de `retentativas`.",
        { ordem: { value: ["A", "B", "C", "A", "C"], points: 4 }, aprovados: { value: ["B", "A"], points: 3 }, reprovados: { value: ["C"], points: 3 }, fim: { value: 10, points: 3 }, retentativas: { value: 2, points: 2 } },
        "As duas primeiras falhas recolocam A e C no fim. A passa na segunda tentativa; C falha de novo. Foram 5 tentativas de 2 segundos.",
      ),
    ],
  },
  {
    kind: "dev-quiz",
    revision: 3,
    title: "Telemetria do speedrun",
    stages: [
      parts(
        "Picos no gráfico",
        "As latências em ms são `[12, 80, 35, 80, 10, 22]`. Informe a `mediana`, quantas amostras foram `lentas` (acima de 40) e a `amplitude` (máximo menos mínimo).",
        { mediana: { value: 28.5, points: 2 }, lentas: { value: 2, points: 1 }, amplitude: { value: 70, points: 2 } },
        "Em ordem: 10, 12, 22, 35, 80, 80. A mediana é a média de 22 e 35.",
      ),
      parts(
        "Estatística por sessão",
        "As amostras são A: 20, 50, 30 e B: 10, 70, 20, 20. Um pico é uma amostra acima de 40. Dê `mediaA` e `mediaB` com duas casas decimais, `picos` no total e `maior` como a sessão que teve o maior pico.",
        { mediaA: { value: 33.33, points: 3 }, mediaB: { value: 30, points: 3 }, picos: { value: 2, points: 2 }, maior: { value: "B", points: 2 } },
        "A soma 100 em três amostras. B soma 120 em quatro e tem o maior pico, 70.",
      ),
      parts(
        "Deduplique a telemetria",
        "As amostras são `(id, mapa, ms)`. Só vale a primeira ocorrência de cada id, e acima de 40 ms é lento.\n\n```text\na lobby 20 | b boss 55 | a boss 80 | c lobby 60\nd boss 30 | b lobby 15 | e boss 45 | f lobby 40\n```\nDê `medianas` por mapa, `lentas` por mapa, `duplicadas` no total, `validas` no total e `mapaMaisLento` pela maior mediana.",
        {
          medianas: { value: { lobby: 40, boss: 45 }, points: 4 }, lentas: { value: { lobby: 1, boss: 2 }, points: 4 },
          duplicadas: { value: 2, points: 2 }, validas: { value: 6, points: 2 }, mapaMaisLento: { value: "boss", points: 3 },
        },
        "Remova a segunda a e a segunda b. Lobby fica com 20, 40, 60; boss, com 30, 45, 55. O limite de lentidão não inclui 40.",
      ),
    ],
  },
  ...challengeVariants,
]

export const devChallengeCount = catalog.length

export function nextDevChallenge(index: number) {
  const cursor = index % devChallengeCount
  return { cursor, challenge: catalog[cursor] }
}

export function stagePoints(stage: DevStage) {
  return stage.answer.type === "choice" ? 5 : Object.values(stage.answer.checks).reduce((total, item) => total + item.points, 0)
}

export function gradeAnswer(stage: DevStage, source: string) {
  if (!source.trim() || source.length > answerLimit) return null
  const answer = stage.answer
  if (answer.type === "choice") {
    if (!choiceLetters.some((value) => value === source)) return null
    return source === answer.value ? stagePoints(stage) : 0
  }

  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    return null
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const supplied = value as Record<string, unknown>
  const fields = Object.entries(answer.checks).filter(([key]) => Object.hasOwn(supplied, key))
  if (!fields.length) return null
  return fields.reduce((total, [key, expected]) =>
    total + (isDeepStrictEqual(supplied[key], expected.value) ? expected.points : 0), 0)
}
