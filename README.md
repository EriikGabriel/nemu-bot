# Nemu Bot

Bot de Discord para celebrar aniversários, organizar sessões de cinema, personalizar o servidor em datas festivas e criar salas de voz temporárias.

## Comandos principais

| Recurso | Como usar |
| --- | --- |
| Aniversários | Use `/birthday set` para registrar sua data e `/birthday remove` para remover o cadastro. O `/birthday panel` configura o canal de avisos, a mensagem e o cargo temporário. Os avisos saem à meia-noite de São Paulo. |
| Cinema | Use `/cinema suggest` para indicar um filme e `/cinema suggestions` para acompanhar suas indicações. A equipe define o canal com `/cinema setup` e prepara a seleção e a votação em `/cinema panel`. |
| Salas temporárias | Configure o sistema com `/tempvoice system create`, o modelo com `/tempvoice template set` e o canal de entrada com `/tempvoice join add`. Ao entrar nesse canal, o membro ganha uma sala e um cartão com controles de configuração e acesso. Use `/room panel` para abrir o resumo privado. |
| Festividades | Use `/festivity panel` para gerenciar o calendário de nome e ícone do servidor. `/festivity set` cadastra uma data e `/festivity default` define o visual fora das festividades. |
| Programação | Use `/dev pair tema:"Aprender Rust"` para abrir uma sala temporária, `/dev binary texto:"Oi"` para converter texto em binário UTF-8, ou `/dev hello-world` para explorar exemplos por linguagem. |
| Mensagens da Nemu | Administradores podem publicar em um canal com `/say canal:#avisos mensagem:"Boa noite, Quartinho!"`. |
| Sidequests | Use `/sidequest` para aceitar os pedidos da Nemu e ver seu progresso. Abra `/sidequest leaderboard:Monthly` ou `/sidequest leaderboard:Yearly` para consultar os pontos do servidor. |

**Rotina da Nemu.** A presença do bot muda automaticamente no horário de São Paulo. A Nemu fica ausente quando dorme, sobretudo entre 06h e 14h, e ocupada ao jogar ou mexer em algum projeto no VS Code. Ela joga mais à tarde e à noite e só programa de vez em quando, entre 19h e meia-noite. Nos intervalos, fica disponível. Os jogos vêm dos dez primeiros por visitas no [PopScore do IGDB](https://api-docs.igdb.com/#popscore). A rotina usa as mesmas credenciais do IGDB das sidequests e fica disponível quando não consegue buscar a lista para jogar.

Para abrir uma sala de pair programming, entre em uma call do servidor e escolha **Confirmar e entrar** na resposta privada. O Nemu abre a sala oculta e move você para lá. Convide outras pessoas pelo menu **Acesso e membros**. O comando usa um sistema TempVoice ativo e acessível. Se houver mais de um, indique o nome em `sistema`. O cartão da sala inclui o tema, a tecnologia, o objetivo e o link, quando informados.

**Desafio Dev semanal.** A administração ou moderação escolhe o canal com `/dev challenge canal:#programacao`. Use `/dev challenge` para jogar e **Como jogar** para ler as regras. A rotação tem 54 desafios e o placar fecha à meia-noite de segunda-feira, no horário de São Paulo. Configure o prêmio com `/dev challenge cargo:@Campeão Dev`. Use um cargo decorativo dedicado abaixo do cargo do Nemu, que precisa de **Gerenciar cargos**.

**Nemu Points.** Use `/nemu points view` para ver seu saldo e o ranking do servidor. As sidequests creditam os pontos ao concluir a missão. O Desafio Dev credita no fechamento da rodada, junto com o gabarito. O saldo é por servidor e continua acumulado entre rodadas, meses e anos. Administradores podem definir o saldo de um membro com `/nemu points set usuário:@membro saldo:100`.

**Lojinha da Nemu.** Abra `/nemu shop view` para encontrar o **Ingresso Dourado** (300), o **Pedido à Nemu** (600) e a **Caixa da Última Página**, reservada a quem vence o ranking anual de sidequests. O ingresso reserva uma vaga para seu filme na próxima votação. Há um ingresso ativo por servidor, e o filme volta à fila se a votação for cancelada. Compras debitam o saldo disponível e preservam o total conquistado no ranking.

Use `/nemu shop orders` para acompanhar seus resgates. A administração consulta a fila manual com `/nemu shop orders entregas:True` e registra a conclusão com `/nemu shop deliver pedido:ID`. O prêmio da edição anual mais recente é revelado somente à pessoa campeã e entregue em privado.

**Sidequests semanais.** A Nemu publica três missões às segundas, à meia-noite de São Paulo. A rotação cobre 54 semanas e inclui edições de Natal, Ano-Novo, Páscoa, Dia do Gamer e Dia das Mulheres. O tempo conta depois do aceite, enquanto um jogo elegível aparece na atividade do Discord. Fechar o jogo, ocultar a atividade ou ficar invisível pausa a contagem. O placar anual recomeça em 1º de janeiro, no horário de São Paulo.

Para ativar o minigame, configure `IGDB_CLIENT_ID` e `IGDB_CLIENT_SECRET` de um aplicativo confidencial do [Twitch Developer Console](https://dev.twitch.tv/console/apps), habilite **Presence Intent** no Discord Developer Portal e use `/sidequest-admin setup channel:#sidequests`. Administradores podem ver regras, IDs do catálogo e totais de conclusão com `/sidequest-admin inspect`.

No Dia das Mulheres, vale qualquer jogo com protagonista mulher identificado pelo [catálogo do IGDB](https://www.igdb.com/categories/female-protagonist).

Use `/sidequest-admin calendar` para navegar pelas próximas 54 semanas ou informe `year` para consultar um ano inteiro. `mission` abre os detalhes da vaga e da missão padrão. Use datas no formato `DD/MM/AAAA`, como `08/03/2027`.

`/sidequest-admin create date:08/03/2027 slot:1` abre um formulário com título, objetivo, tipo, minutos e agradecimento. `edit` abre o mesmo formulário e mantém os valores dos campos deixados em branco. Informe pontos, gênero, jogos do IGDB e nome de uma data especial pelas opções `points`, `genre`, `games` e `event` do comando. Use `new-date` em `edit` para reagendar, `delete` para remover a missão da vaga e `restore` para restaurar a missão padrão.

Uma missão personalizada abre na data marcada e termina no fechamento semanal. Mudar as regras de uma vaga ativa reinicia o progresso em aberto da vaga e preserva os pontos conquistados. Alterações de semanas encerradas ficam no calendário.

Com `/sidequest-admin roles`, escolha um cargo decorativo para o campeão mensal e três cargos distintos para o pódio anual. O mensal vale durante o mês seguinte ao fechamento. Os três anuais permanecem até a próxima premiação anual. Em caso de empate, ganha quem concluiu mais missões e depois quem atingiu a pontuação final primeiro. Se ainda houver empate, o ID do Discord define a ordem. Use cargos exclusivos para as premiações e mantenha-os abaixo do cargo do Nemu.

### Permissões

- `/birthday panel`, `/cinema panel` e `/festivity panel` exigem a permissão **Administrador** ou um cargo listado em `MODERATOR_ROLE_IDS`.
- `/room panel` pode ser aberto pelo dono atual da sala ou por quem tem **Gerenciar canais**, enquanto estiver conectado à sala temporária.
- Os cargos em `CINEMA_ROLE_IDS` podem organizar a seleção e a votação. Os de `FESTIVITY_ROLE_IDS` podem usar `/festivity set` e `/festivity default`. Configure os IDs separados por vírgula no `.env`.
- `/festivity` e `/tempvoice` ficam ocultos por padrão para quem não tem **Administrador**. Em **Configurações do servidor → Integrações → Nemu**, libere os dois grupos para os cargos de moderação e `/festivity` também para os cargos de festividades. Os subcomandos restritos de `/birthday` e `/cinema` permanecem visíveis e respondem em privado se faltar permissão.

## Sugestões de emojis personalizados

Use o avatar da Nemu como base. Mantenha o mesmo traço e escolha um elemento fácil de reconhecer em tamanho pequeno para cada emoji.

| Nome | Como desenhar | Onde usar |
| --- | --- | --- |
| `nemu_festa` | Nemu com chapéu de festa e dois confetes. O chapéu deve ficar legível mesmo em tamanho pequeno. | Anúncios de aniversário, inclusive o da própria Nemu, e a prévia em `/birthday panel`. |
| `nemu_cinema` | Nemu segurando um balde de pipoca com listras bem visíveis. | Cartaz da sessão e botão **Sugerir para uma próxima sessão**. |
| `nemu_ingresso` | Ingresso com pontas recortadas e a silhueta da Nemu no centro. | Menu de votação, para que o símbolo indique a ação de votar. |
| `nemu_sala` | Nemu de headset com o microfone ao lado do rosto. | Cartão da sala temporária e botão **Ver resumo privado**. |
| `nemu_chave` | Chave com a silhueta da Nemu na cabeça e dentes bem definidos. | Menu **Acesso e membros**, que reúne convites, bloqueios e transferência de dono. |
| `nemu_calendario` | Folha de calendário com uma estrela grande no centro. | `/festivity panel` e cartões de prévia de festividades. |

Comece com `nemu_festa`, `nemu_cinema` e `nemu_sala`. Se quiser animar um deles, faça o `nemu_festa` soltar confete. Para ações comuns como confirmar, voltar e remover, ✅, ↩️ e ✖️ funcionam bem.

Cadastre os emojis em **Discord Developer Portal → Nemu → Emojis**. No texto de uma mensagem enviada pelo bot, use `<:nome:ID>` para emoji estático ou `<a:nome:ID>` para animado. Para experimentar no anúncio de aniversário, cole a referência em **Anúncios → Editar mensagem** e abra **Ver prévia privada** no `/birthday panel`.

```text
<:nemu_festa:123456789012345678> Feliz aniversário, {user}!
```

Troque o ID do exemplo pelo ID do emoji cadastrado. Para usar um emoji em um botão ou menu, configure o ID no código do componente.

## Como rodar

Use Node.js 22 (a partir da versão 22.12), pnpm e PostgreSQL. Copie [`.env.example`](.env.example) para `.env` e preencha `BOT_TOKEN`, `DATABASE_URL` e `DIRECT_URL`. Para a busca de filmes, configure também o token de leitura do [TMDB](https://www.themoviedb.org/settings/api) em `TMDB_READ_ACCESS_TOKEN`.

```sh
pnpm install
pnpm exec prisma migrate deploy
pnpm build
pnpm start
```

Para validar o código, use `pnpm check`. Rode as suítes com `node --test tests/*.test.mjs` após o build. No Render, importe o [`render.yaml`](render.yaml) e configure as mesmas variáveis no serviço.

## Créditos

O Nemu usa a base do [Constatic](https://github.com/rinckodev/constatic). O projeto usa a API, os dados e as imagens do [TMDB](https://www.themoviedb.org/) de forma independente, sem endosso ou certificação do TMDB.

O catálogo de jogos das sidequests vem do [IGDB](https://www.igdb.com/).
