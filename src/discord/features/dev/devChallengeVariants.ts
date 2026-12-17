import { type DevChallenge, type DevStage } from "./devChallenges.js"

type Checks = Extract<DevStage["answer"], { type: "parts" }>["checks"]

export function parts(title: string, prompt: string, checks: Checks, explanation: string): DevStage {
  return { title, prompt, answer: { type: "parts", checks }, explanation }
}

const locations = [
  "Arena", "Pixel Café", "Oficina", "Lobby", "Estação", "Laboratório",
  "Observatório", "Vila", "Fortaleza", "Arquivo", "Hangar", "Subsolo",
]

function queueRound(location: string, n: number): DevChallenge {
  const times = [n + 4, 2 + n % 4, 1 + (n * 3) % 6, 2 + (n * 5) % 7]
  const names = ["A", "B", "C", "D"]
  const busy = [0, 0]
  const runs = times.map((duration, i) => {
    const worker = busy[0] <= busy[1] ? 0 : 1
    const start = busy[worker]
    busy[worker] += duration
    return { name: names[i], start, end: busy[worker] }
  })
  const order = runs.toSorted((a, b) => a.end - b.end || a.name.localeCompare(b.name)).map(({ name }) => name)
  const retry = n % 2 ? "C" : "B"
  const attempts = ["A", "B", "C", "A", retry]
  return {
    kind: "dev-quiz", revision: 3, title: `Fila de tarefas · ${location}`,
    stages: [
      parts("Fila de um worker",
        `Um worker começa em t=0, pega A, B e C em ordem e passa imediatamente à próxima tarefa. Durações em segundos: A=${times[0]}, B=${times[1]} e C=${times[2]}. Informe \`inicioB\`, \`inicioC\` e \`fim\`.`,
        { inicioB: { value: times[0], points: 2 }, inicioC: { value: times[0] + times[1], points: 2 }, fim: { value: times[0] + times[1] + times[2], points: 1 } },
        "Cada tarefa começa quando a anterior termina. O tempo final é a soma das três durações."),
      parts("Dois workers em paralelo",
        `A fila A, B, C, D começa em t=0, com dois workers livres. Cada worker livre pega imediatamente o primeiro da fila. As durações são ${times.join(", ")} segundos, respectivamente. Informe \`inicioC\`, \`inicioD\`, \`fim\` e a lista de conclusão em \`ordem\`. Em conclusões simultâneas, use a ordem alfabética.`,
        { inicioC: { value: runs[2].start, points: 2 }, inicioD: { value: runs[3].start, points: 2 }, fim: { value: Math.max(...busy), points: 3 }, ordem: { value: order, points: 3 } },
        `Cada worker fica disponível ao concluir sua tarefa. A, B, C e D terminam respectivamente em ${runs.map(({ end }) => end).join(", ")}.`),
      parts("Tentativas com novo atraso",
        `Um worker processa A, B, C. A falha de primeira e passa na segunda. ${retry} falha sempre, e a outra tarefa passa de primeira. A primeira falha reenvia a tarefa para o fim; a segunda encerra o item. A primeira tentativa dura ${times[1]} s e toda retentativa dura ${times[2]} s. Informe \`ordem\`, \`aprovados\` em ordem de conclusão, \`reprovados\`, \`fim\` em segundos e \`retentativas\`.`,
        {
          ordem: { value: attempts, points: 4 }, aprovados: { value: [retry === "C" ? "B" : "C", "A"], points: 3 },
          reprovados: { value: [retry], points: 2 }, fim: { value: 3 * times[1] + 2 * times[2], points: 4 }, retentativas: { value: 2, points: 2 },
        },
        `As primeiras tentativas ocorrem em A, B, C. As duas tarefas que falham voltam no fim, primeiro A e depois ${retry}.`),
    ],
  }
}

function cacheRound(location: string, n: number): DevChallenge {
  const ttl = n + 3
  const reads = [0, ttl - 1, ttl, ttl + 2, ttl + 3, 2 * ttl + 3]
  return {
    kind: "dev-quiz", revision: 3, title: `Cache de conteúdo · ${location}`,
    stages: [
      parts("O primeiro prazo",
        `Um item entra no cache em t=${n}, com validade de ${ttl} s e expiração no instante exato. As leituras não prorrogam a validade. Informe \`prazo\`, a primeira leitura que perde o cache entre t=${n + ttl - 1} e t=${n + ttl} em \`primeiraFalta\`, e se a leitura em t=${n + ttl - 1} foi um \`acerto\` (booleano).`,
        { prazo: { value: n + ttl, points: 2 }, primeiraFalta: { value: n + ttl, points: 2 }, acerto: { value: true, points: 1 } },
        "A leitura um segundo antes do prazo ainda usa o cache. A leitura no prazo já precisa carregar."),
      parts("Dois relógios",
        `A entra no cache em t=0 e B entra em t=${n}. A tem validade de ${ttl} s, B dura ${ttl + 1} s. Nenhum é recarregado. Informe os prazos \`expiraA\` e \`expiraB\`, os itens válidos em t=${ttl} no array \`validos\`, e \`ultimo\` como o nome do item que expira por último.`,
        { expiraA: { value: ttl, points: 2 }, expiraB: { value: n + ttl + 1, points: 3 }, validos: { value: ["B"], points: 3 }, ultimo: { value: "B", points: 2 } },
        "Cada item tem seu próprio relógio. Quando A expira, B ainda está válido."),
      parts("Atualização e invalidação",
        `O servidor começa em v1 e muda para v2 em t=${ttl - 1} antes da leitura desse instante. Um carregamento armazena por ${ttl} s. Em t=${ttl + 3}, o servidor muda para v3 e invalida o cache antes da leitura. Leia nos segundos ${reads.join(", ")}. Informe \`valores\` das leituras, horários de \`buscas\`, total de \`acertos\`, \`versaoFinal\` e \`proximoPrazo\` (todas as expirações são exatas).`,
        {
          valores: { value: ["v1", "v1", "v2", "v2", "v3", "v3"], points: 4 },
          buscas: { value: [0, ttl, ttl + 3, 2 * ttl + 3], points: 4 },
          acertos: { value: 2, points: 2 }, versaoFinal: { value: "v3", points: 2 },
          proximoPrazo: { value: 3 * ttl + 3, points: 3 },
        },
        "As leituras antes da expiração são acertos. A invalidação força uma busca de v3 e reinicia a validade."),
    ],
  }
}

function dataRound(location: string, n: number): DevChallenge {
  const a = n + 5
  const b = n * 2 + 2
  const c = 2 * n + 4
  const scores = [
    { name: "Ana", points: a + 4 },
    { name: "Bia", points: b },
    { name: "Caio", points: c + 1 },
  ].toSorted((left, right) => right.points - left.points || left.name.localeCompare(right.name))
  return {
    kind: "dev-quiz", revision: 3, title: `Relatório de partidas · ${location}`,
    stages: [
      parts("Partidas com status",
        `Ana tem uma partida aprovada de ${a} pontos, outra cancelada de ${b} e uma aprovada de 4. Bia tem uma aprovada de ${b}. Some apenas as aprovadas. Informe \`ana\`, \`bia\` e o total \`geral\`.`,
        { ana: { value: a + 4, points: 2 }, bia: { value: b, points: 2 }, geral: { value: a + 4 + b, points: 1 } },
        "A partida cancelada de Ana não entra na soma."),
      parts("Top 2 por pontos",
        `As partidas válidas são Ana: ${a}, 4; Bia: ${b}; Caio: ${c}, 1. Some por jogador, ordene do maior total para o menor e desempate por nome em ordem alfabética. Informe \`nomes\` e \`totais\` do top 2, \`soma\` de todos e a \`diferenca\` entre líder e último.`,
        {
          nomes: { value: scores.slice(0, 2).map(({ name }) => name), points: 3 },
          totais: { value: scores.slice(0, 2).map(({ points }) => points), points: 3 },
          soma: { value: a + 4 + b + c + 1, points: 2 }, diferenca: { value: scores[0].points - scores[2].points, points: 2 },
        },
        `Os totais em ordem são ${scores.map(({ name, points }) => `${name} ${points}`).join(", ")}.`),
      parts("Deduplicação antes do agrupamento",
        `Cada linha é (id, jogador, pontos, válida?). Mantenha a primeira linha de cada ID e descarte depois as inválidas.\n\n\`\`\`text\na Ana ${a} sim | b Bia ${b} sim | a Bia 1 sim\nc Caio ${c} não | d Ana 4 sim | c Caio 1 sim\ne Caio 1 sim | f Bia ${n} sim\n\`\`\`\nInforme \`totais\` como objeto por jogador, \`duplicadas\` (quantas), \`invalidas\` após deduplicar, \`validas\` e \`maior\` (maior total, empate por nome). `,
        {
          totais: { value: { Ana: a + 4, Bia: b + n, Caio: 1 }, points: 4 },
          duplicadas: { value: 2, points: 3 }, invalidas: { value: 1, points: 2 }, validas: { value: 5, points: 3 },
          maior: { value: a + 4 >= b + n ? "Ana" : "Bia", points: 3 },
        },
        "A primeira linha c é inválida. Ela mantém a precedência sobre a segunda c, que é duplicada.",
      ),
    ],
  }
}

function inventoryRound(location: string, n: number): DevChallenge {
  const capacity = n + 5
  const reservation = n + 2
  return {
    kind: "dev-quiz", revision: 3, title: `Estoque do servidor · ${location}`,
    stages: [
      parts("Saldo sem estoque negativo",
        `Comece com ${capacity} itens. Saem ${reservation}, entram 2 e alguém tenta retirar 6. Uma retirada que tiver saldo insuficiente falha inteira. Informe \`antesDaTentativa\`, \`saldo\` e \`recusou\` (booleano).`,
        { antesDaTentativa: { value: 5, points: 2 }, saldo: { value: 5, points: 2 }, recusou: { value: true, points: 1 } },
        "Depois da primeira retirada e da entrada de 2, restam 5. A retirada de 6 é recusada."),
      parts("Capacidade e reposição",
        `O estoque aceita até ${capacity} itens e começa com ${reservation}. Uma entrega de 5 encaixa o que cabe e descarta o excedente. Depois saem 4 itens e entra uma entrega de 3. Informe \`descartados\`, \`aposEntrega\` (logo após a primeira), \`final\` e \`livres\`.`,
        { descartados: { value: 2, points: 2 }, aposEntrega: { value: capacity, points: 2 }, final: { value: capacity - 1, points: 3 }, livres: { value: 1, points: 3 } },
        "A primeira entrega enche as três vagas e descarta dois itens. A saída de quatro e a entrada de três deixam uma vaga."),
      parts("Confirmação e cancelamento",
        `Comece com saldo ${capacity}. Reservar retira do saldo e cancelar devolve; confirmar mantém o saldo. Pedidos sem saldo são recusados inteiros. Reserve \`r1\` com ${reservation}; tente \`r2\` com 4; reserve \`r3\` com 2; cancele \`r1\`; reserve \`r4\` com ${reservation + 1}; confirme \`r3\`. Informe \`saldo\`, \`recusados\`, \`confirmados\`, \`cancelados\` e \`pendentes\`. Use listas de IDs em ordem.`,
        {
          saldo: { value: 0, points: 4 }, recusados: { value: ["r2"], points: 3 }, confirmados: { value: ["r3"], points: 2 },
          cancelados: { value: ["r1"], points: 3 }, pendentes: { value: ["r4"], points: 3 },
        },
        "Depois de r1 restam 3 e r2 falha. r3 deixa 1, cancelar r1 repõe o suficiente para r4 usar todo o saldo.",
      ),
    ],
  }
}

export const challengeVariants = locations.flatMap((location, index) => {
  const n = index + 1
  return [queueRound(location, n), cacheRound(location, n), dataRound(location, n), inventoryRound(location, n)]
})
