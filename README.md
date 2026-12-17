# Nemu Bot

> [!NOTE]
> This project **base** can be generated using the [Constant CLI](https://github.com/rinckodev/constatic)
> See the full documentation for this base by accessing: https://constatic-docs.vercel.app/docs/discord/start

This is the most complete discord bot base you've ever seen! Developed by [@rinckodev](https://github.com/rinckodev), this project uses typescript in an incredible way to provide complete structures and facilitate the development of your discord bot.

> [!WARNING] > [NodeJs](https://nodejs.org/en) version required: 20.12 or higher

## Scripts

- `dev`: running bot in development
- `build`: build the project
- `watch`: running in watch mode
- `start`: running the compiled bot

## Comandos do Discord

### Quem pode configurar o bot

Quem tem a permissão **Administrador** pode usar todos os comandos de configuração. Para delegar tarefas, ative o **Modo desenvolvedor** no Discord, clique com o botão direito no cargo e escolha **Copiar ID do cargo**. Preencha as variáveis no `.env` local ou em **Environment** no Render e reinicie o bot.

| Variável             | Acesso concedido                                                         |
| -------------------- | ------------------------------------------------------------------------ |
| `MODERATOR_ROLE_IDS` | Gerenciar aniversários, configuração do TempVoice, festividades e cinema |
| `FESTIVITY_ROLE_IDS` | Gerenciar festividades, incluindo nome e ícone do servidor               |
| `CINEMA_ROLE_IDS`    | Preparar a seleção, analisar indicações e gerenciar votações |

Cada variável aceita um ou mais IDs separados por vírgula. Em branco, ela não concede acesso adicional. Por exemplo, use `CINEMA_ROLE_IDS=123456789012345678,234567890123456789` com os IDs reais dos organizadores. Qualquer membro com acesso ao canal de cinema pode votar e sugerir filmes.

Os comandos aparecem no Discord depois que o bot é iniciado e registrado no servidor. Os exemplos abaixo usam nomes ilustrativos; selecione canais e usuários pelo menu de opções do Discord.

| Comando ou ação | Quem pode usar |
| --- | --- |
| `/birthday set` e `/birthday remove` | Qualquer membro para seu próprio cadastro. Administração e moderação também podem alterar o cadastro de outra pessoa. |
| `/birthday panel`, `list`, `channel`, `icon` e `test` | Administração e moderação. A lista e o painel são privados. |
| `/cinema suggest` e `suggestions` | Membros enviam e acompanham suas indicações. A organização do cinema pode revisar a fila. |
| Votar no cartaz | Membros com acesso ao canal da votação. |
| `/cinema setup` e todos os subcomandos de `/tempvoice` | Administração e moderação. |
| `/cinema panel`, `search` e `open` | Administração, moderação e cargos de cinema. |
| `/festivity default`, `set` e `panel` | Administração, moderação e cargos de festividades. |
| `/room panel` | Dono da sala temporária ou membro com **Gerenciar canais**, conectado à sala. |

### Aniversários

| Comando             | O que faz                                                                                                                                                                  | Exemplo                                      |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `/birthday panel`   | Configura canal, mensagem e cargo temporário. Inclui prévia privada e restauração da mensagem padrão. | `/birthday panel` |
| `/birthday set`     | Registra ou atualiza seu aniversário. `day` e `month` são obrigatórios; `year` e `user` são opcionais. Se `user` não for informado, registra para quem executou o comando. | `/birthday set day:14 month:3 year:1998`     |
| `/birthday list`    | Lista os aniversários registrados. Pode filtrar por mês (1 a 12).                                                                                                          | `/birthday list month:3` ou `/birthday list` |
| `/birthday remove`  | Remove o aniversário de um usuário; por padrão, remove o seu.                                                                                                              | `/birthday remove user:@Pessoa`              |
| `/birthday channel` | Define o canal de texto onde serão publicados os avisos de aniversário.                                                                                                    | `/birthday channel channel:#aniversarios`    |
| `/birthday icon` | Define a imagem compartilhada pelos aniversários do servidor. | `/birthday icon image_url:<link do CDN do Discord>` |

Para configurar avisos, defina o canal com `/birthday channel`. O agendamento inicia após o login do bot e envia os anúncios às **00:00 no fuso `America/Sao_Paulo`**, usando o canal configurado de cada servidor. Não é necessário definir `BIRTHDAY_CHANNEL_ID`. O bot precisa estar conectado nesse horário; anúncios perdidos enquanto estiver desligado não são recuperados automaticamente.

No menu **Anúncios** de `/birthday panel`, escolha **Editar mensagem**. Use `{user}` para mencionar o aniversariante, `{name}` para o nome no servidor, `{server}` para o servidor e `{date}` para a data em DD/MM. Exemplo: `🎂 Feliz aniversário, {user}! A galera do {server} te deseja um dia especial.` A prévia é privada e o anúncio personalizado é publicado para cada aniversariante.

Se a Nemu tiver aniversário cadastrado, ela publica um anúncio separado em primeira pessoa, mesmo quando outros membros fazem aniversário no mesmo dia. Só administradores do servidor podem personalizar esse texto em **Aniversário da Nemu**, no `/birthday panel`. O menu também oferece prévia privada e restauração da mensagem padrão.

Sugestões para a mensagem da Nemu:

- `🎂 Hoje é meu aniversário! Já coloquei meu chapéu de festa. Obrigada por fazerem parte da minha história no {server}! 🥳`
- `🎮 Subi de nível! Meu aniversário é hoje, {date}. Quem traz o bolo e quem abre a call?`
- `🧁 Bug ou feature? Hoje eu faço aniversário e estou aceitando petiscos, figurinhas e parabéns!`

Em **Cargo temporário**, escolha um cargo decorativo abaixo dos cargos mais altos do Nemu e de quem configura. O bot precisa de **Gerenciar cargos**. O cargo dura até a meia-noite de São Paulo, e o Nemu recupera atribuições e remoções pendentes ao iniciar. Cargos que a pessoa já tinha são preservados.

Para usar um ícone de aniversário, salve a imagem com `/birthday icon image_url:<link>`. Cadastre também a data da Nemu com `/birthday set day:<dia> month:<mês> user:@Nemu`. A mesma imagem vale para a Nemu e para aniversários de membros do servidor. Ela tem prioridade sobre o ícone do calendário e das prévias das 00:00 à próxima meia-noite, no horário de São Paulo. Depois, o bot restaura o visual previsto para a data. O nome do servidor segue o calendário e os testes, e a troca de ícone funciona mesmo sem canal de anúncios.

Para testar sem esperar meia-noite:

1. Execute `/birthday channel channel:#aniversarios` e confira se o bot pode visualizar e enviar mensagens no canal.
2. Cadastre uma data de teste, por exemplo `/birthday set day:14 month:3` (opcionalmente `user:@Pessoa`).
3. Execute `/birthday test day:14 month:3`. O bot usa a mesma rotina do agendamento, envia uma mensagem real identificada como `[TESTE 14/3]` e informa o resultado em uma resposta privada. O teste não dispara notificações de menção nem altera os cadastros.
4. Para testar os aniversários de hoje, execute apenas `/birthday test`. Restaure a data verdadeira após testar.

O teste exige o mesmo acesso de moderação de `/birthday channel`. Só aniversariantes que ainda são membros do servidor recebem a mensagem. Reinicie o bot após atualizar o código para registrar o subcomando.

### Canais de voz temporários

O comando raiz é `/tempvoice`. Primeiro crie um sistema, depois configure templates e canais de entrada. Quando alguém entrar em um canal de entrada configurado, o bot cria uma sala temporária com base no template escolhido.

#### Sistemas

| Comando                     | O que faz                                                                                                           | Exemplo                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `/tempvoice system create`  | Abre um formulário para criar um sistema, escolher nome e categoria e definir o atraso para excluir uma sala vazia. | `/tempvoice system create`             |
| `/tempvoice system list`    | Lista os sistemas, categoria, atraso de exclusão e estado.                                                          | `/tempvoice system list`               |
| `/tempvoice system edit`    | Abre o formulário para editar nome, categoria ou atraso de um sistema existente.                                    | `/tempvoice system edit name:Jogos`    |
| `/tempvoice system state` | Escolha o sistema pelo nome e defina se está ativo. | `/tempvoice system state system:Jogos enabled:true` |
| `/tempvoice system delete`  | Exclui um sistema e suas configurações relacionadas.                                                                | `/tempvoice system delete name:Jogos`  |

#### Templates

| Comando                      | O que faz                                                                                                                              | Exemplo                                              |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| `/tempvoice template set`    | Abre o formulário para configurar ou atualizar o nome-modelo, limite de usuários e bitrate. Tipos disponíveis: `GAMES` e `QUARTINHOS`. | `/tempvoice template set system:Jogos type:GAMES`    |
| `/tempvoice template list`   | Lista os templates definidos para um sistema.                                                                                          | `/tempvoice template list system:Jogos`              |
| `/tempvoice template remove` | Remove um template de um sistema.                                                                                                      | `/tempvoice template remove system:Jogos type:GAMES` |

#### Canais de entrada

| Comando                  | O que faz                                                                                           | Exemplo                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `/tempvoice join add`    | Registra um canal de voz como entrada para criação de salas, associando sistema e tipo de template. | `/tempvoice join add system:Jogos channel:#Criar sala type:GAMES` |
| `/tempvoice join list`   | Lista os canais de entrada. Pode filtrar por sistema.                                               | `/tempvoice join list system:Jogos` ou `/tempvoice join list`     |
| `/tempvoice join remove` | Desregistra um canal de entrada.                                                                    | `/tempvoice join remove channel:#Criar sala`                      |

**Exemplo de configuração:** crie o sistema `/tempvoice system create`, configure `/tempvoice template set system:Jogos type:GAMES`, e registre o canal de voz com `/tempvoice join add system:Jogos channel:#Criar sala type:GAMES`. Depois, membros entram em `#Criar sala` para receber uma sala temporária.

## Configuração

Use Node.js 20.12 ou superior. Copie `.env.example` para `.env` e preencha:

- `BOT_TOKEN`: token do bot no Discord Developer Portal.
- `DATABASE_URL` e `DIRECT_URL`: conexões para um PostgreSQL. Podem ser a mesma URL; provedores que oferecem conexão pooled e direta podem usar uma URL para cada.
- `WEBHOOK_LOGS_URL` e `GUILD_ID`: opcionais.

Para preparar o banco local ou remoto pela primeira vez, instale as dependências e aplique as migrações:

```sh
pnpm install
pnpm exec prisma migrate deploy
pnpm build
pnpm start
```

## Deploy no Render com Neon

O bot mantém uma conexão Gateway com o Discord. O Render Free hiberna serviços web sem tráfego por 15 minutos, então este projeto expõe `GET /api/health` e usa `@rafaelhdsv/keep-alive` para fazer um self-ping a cada 10 minutos. No Render, `RENDER_EXTERNAL_URL` fornece a URL pública automaticamente. Isso reduz a hibernação por inatividade, mas não impede reinícios, falhas ou mudanças nas regras do plano.

O arquivo `render.yaml` configura o serviço web, health check, Node.js 22 e comandos de build/start. Importe esse Blueprint no Render e adicione os secrets `BOT_TOKEN`, `DATABASE_URL` e `DIRECT_URL`. No Render, o comando inicia o build sem carregar `.env`; a plataforma injeta as variáveis configuradas no painel. As demais variáveis (`WEBHOOK_LOGS_URL`, `GUILD_ID`) são opcionais. Não suba `.env` ao Git. A rota de health não consulta o banco.

Crie um projeto PostgreSQL no Neon e use a connection string com SSL nas variáveis do Render. `DATABASE_URL` é usada pelo bot e `DIRECT_URL` pelas migrações Prisma; para Neon, use a URL pooled para `DATABASE_URL` e a URL direta para `DIRECT_URL`, ambas com `sslmode=require`. O Neon suspende o compute após período ocioso; a primeira conexão pode levar mais tempo.

Antes do primeiro deploy, aplique as migrações usando a URL direta do Neon em um ambiente com dependências instaladas e variáveis carregadas:

```sh
pnpm install --frozen-lockfile
pnpm exec prisma migrate deploy
```

O plano gratuito do Render tem 750 horas mensais por workspace; com o serviço acordado o mês inteiro, ele consome quase toda essa cota. O Neon Free também tem limites de compute, armazenamento e transferência. Acompanhe ambos os painéis e faça backups/exportações dos dados. Esta configuração é adequada para hobby, sem SLA; o ping não recupera um processo que morreu nem garante disponibilidade contínua. Se hospedar fora do Render, defina `KEEP_ALIVE_URL` com a URL pública base do serviço.

Para rodar localmente, `pnpm start` carrega `.env` depois de compilar.

## Estrutura do projeto

- `src/discord/features/` reúne regras, consultas, painéis e rotinas de aniversários, cinema, festividades e voz temporária.
- `src/discord/commands/`, `events/` e `responders/` contêm os pontos de registro do Constatic para comandos, eventos e formulários do Discord.
- `src/discord/shared/` reúne permissões e componentes reutilizados pelas funcionalidades. `src/lib/` contém utilitários independentes do Discord.
- `src/database/` contém a conexão e o cliente Prisma gerado. O schema e as migrações ficam em `prisma/`.
- `src/server/` contém a rota de health check. As suítes automatizadas ficam em `tests/`.

Use `@features/`, `@shared/`, `@commands/`, `@database/` e `@lib/` para importar entre pastas.
Mantenha a extensão `.js` nos imports, como em `@features/cinema/tmdb.js`.

## Tasks and Features

- [x] Create a private voice channel per user permissions. Based on a current playing game. Temporary and secure;
- [x] Register events and automatic change icons in festive dates;
- [x] Register and wish birthdays members;
- [ ] Programmer features;
- [ ] Music bot features;
- [ ] Dar petisco pra Nemu
- [x] Mudar ícone do servidor no aniversário de alguém ou da Nemu
- [x] A nemu convida para o aniversário dela (🎂 Hoje é meu aniversário! Já coloquei meu chapéu de festa. Obrigada por fazerem parte da minha história no {server}! 🥳)

## Controle das salas temporárias

A administração usa `/tempvoice system`, `/tempvoice template` e `/tempvoice join` e exige acesso de administração ou moderação. Ao criar uma sala, o Nemu publica um cartão com os menus **Configurações** e **Acesso e membros** no próprio chat da sala. O botão **Ver resumo privado** e o comando `/room panel` mostram o resumo em uma resposta efêmera. Só o dono atual ou moderadores com **Gerenciar canais** podem alterar a sala, inclusive ao enviar formulários já abertos.

Novos templates GAMES começam abertos; QUARTINHOS começam fechados. No formulário `/tempvoice template set`, use `OPEN` (todos veem e entram), `CLOSED` (todos veem, dono e convidados entram) ou `HIDDEN` (só dono, convidados e moderação veem e entram). Templates e salas existentes são migrados como abertos. O bot aplica permissões explícitas de canal; permissões da categoria não são copiadas integralmente. Administradores e moderadores mantêm acesso.

Só o dono atual vê o resumo com privacidade, limite, bitrate, convidados e bloqueados no painel privado.

| Controle               | Funcionamento                                                                                 |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| Configurar             | Nome de até 100 caracteres e limite inteiro 0–99 (0 = sem limite).                            |
| Ajustar bitrate        | Valor inteiro em bits/s entre 8000 e o máximo do servidor, aplicado à sala atual.             |
| Alterar status         | Define um texto público de até 500 caracteres no canal de voz. Campo vazio limpa o status.   |
| Privacidade            | Muda entre aberta, fechada e oculta sem expulsar participantes atuais.                        |
| Convidar               | Autoriza um membro e entrega o link do canal privadamente para compartilhar; não envia DM.    |
| Revogar convite        | Remove autorização; em sala restrita, desconecta o convidado presente.                        |
| Bloquear / Desbloquear | Bloqueado não vê nem entra e é desconectado; deve ser desbloqueado antes de receber convite.  |
| Remover da sala        | Desconecta sem bloquear; a pessoa pode voltar se tiver acesso.                                |
| Transferir dono        | Escolhe uma pessoa presente. Controles abertos antes da transferência precisam ser reabertos. |

No menu **Configurações**, o dono pode usar **Salvar perfil** para guardar nome, limite, bitrate e privacidade em um perfil pessoal por servidor. **Aplicar perfil** carrega essas preferências na sala atual. O bitrate é limitado ao máximo atual do servidor, e as listas de acesso da sala são preservadas.

No template, use `{number}` para numerar as salas em sequência por sistema. Ative **Herdar áudio e limite** para copiar bitrate e limite do canal de entrada quando esses campos estiverem vazios no template. As permissões da sala continuam seguindo o modo de privacidade configurado.

Quando o dono sai, o humano que está há mais tempo na sala assume. Após reinício, sem histórico de entrada, o menor ID desempata. Se só restarem bots, o dono registrado permanece. Quando a sala esvazia, a exclusão respeita o atraso do sistema e é cancelada se alguém voltar. Reinícios reconciliam registros, salas vazias e donos ausentes. Configurações e convidados duram só até a exclusão da sala.

Para detectar `{game}`, habilite o intent de presenças no bot e no Developer Portal. Em salas GAMES, o cartão usa a imagem do jogo detectado na criação quando a presença fornece uma miniatura. Sem imagem, aparece o avatar do Nemu. Sem presença, `{game}` usa “Jogando”. O nome e a imagem do jogo ficam definidos na criação. Não use a mesma sala para dados confidenciais: administradores da plataforma mantêm acesso.

Templates GAMES com 🎮 no nome usam um emoji temático para jogos mapeados, como ⛏️ para Minecraft, 🚌 para Fortnite e ⚽ para Rocket League. Os demais jogos mantêm o 🎮.

O bot precisa de **Ver canais**, **Conectar**, **Mover membros**, **Gerenciar canais**, **Gerenciar cargos/permissões**, **Enviar mensagens** e **Ler histórico de mensagens** na categoria/salas. Para o recurso de status, conceda também **Definir status do canal de voz**. O Discord limita a 100 permission overwrites por sala, incluindo cargos e convidados/bloqueados.

Testes automatizados: `pnpm test:tempvoice` (inclui build). Valide tipos com `pnpm check`.

Antes do deploy desta versão: `pnpm install --frozen-lockfile`, `pnpm exec prisma migrate deploy`, `pnpm build`. O build gera o cliente Prisma atualizado automaticamente. Não execute duas instâncias simultâneas do bot: as travas de criação são locais ao processo.

### Validação manual no Discord

1. Com dois membros e um moderador, crie um sistema e templates GAMES/QUARTINHOS; associe canais de entrada distintos.
2. Entre no canal GAMES e confira se o cartão aparece uma vez no chat da sala após o dono ser movido. Mude o nome, o limite e o bitrate pelo menu. Com outra conta, confirme que o cartão é visível e que o resumo da sala aparece apenas para o dono.
3. Feche e depois oculte a sala: o segundo membro perde acesso; um convite entrega link privado e libera o acesso. Bloqueie, desbloqueie e revogue para conferir as restrições.
4. Remova um participante sem bloquear e confira que pode voltar numa sala aberta. Transfira o dono e tente enviar um formulário antigo: deve ser rejeitado.
5. Saia como dono com outra pessoa presente: ela assume. Esvazie e reentre antes do atraso: não deve excluir. Esvazie novamente e aguarde a exclusão.
6. Reinicie com uma sala vazia pendente de exclusão e outra ocupada sem o dono. Confira a exclusão da primeira e a transferência da segunda. O painel da sala ocupada deve permanecer único e mensagens registradas na versão anterior devem perder o conteúdo antigo. Confirme que comandos de outro servidor não acessam essas configurações.
7. Defina e limpe o status da sala. Salve um perfil e aplique-o em outra sala do mesmo servidor. Crie duas salas com um template numerado e confira se o limite e o bitrate seguem o canal de entrada quando a herança está ativa.

## Festividades: ícone automático do servidor

Todos os slash commands e opções têm nomes em inglês, com descrições e respostas em português. O bot precisa de **Gerenciar servidor** para aplicar o nome e o ícone em `/festivity`.

| Comando              | Funcionamento                                                                      | Exemplo                                                            |
| -------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `/festivity default` | Define o nome ou ícone padrão ou remove esse ícone com `remove_icon:true`. | `/festivity default remove_icon:true` |
| `/festivity set`     | Cadastra ou atualiza pelo nome uma festividade anual, com início e fim inclusivos. | `/festivity set name:Natal start:20/12 end:26/12 image_url:<link>` |
| `/festivity panel` | Abre o calendário privado para cadastrar, editar, testar e remover festividades. | `/festivity panel` |

Use **Nova festividade** no menu **Calendário** de `/festivity panel` para abrir o formulário de cadastro. Para editar ou remover uma festividade, escolha a ação no mesmo menu e selecione a festividade pelo nome. O formulário de edição traz o nome, as datas e o nome do servidor preenchidos. Deixe o link de ícone vazio para conservar a imagem atual. A remoção requer confirmação.

Em `image_url`, cole o link direto da imagem, começando com `https://cdn.discordapp.com/` ou `https://media.discordapp.net/`. Para obter o link, abra a imagem no Discord e use **Copiar link**. Use PNG, JPEG ou WebP de até 10 MB, preferencialmente quadrado. O bot reduz imagens maiores que 256 KB e converte WebP em PNG automaticamente. O link precisa estar válido no cadastro. Depois, o bot usa a cópia salva no Neon. Até 30 festividades por servidor; períodos sobrepostos são rejeitados. O mesmo nome atualiza um cadastro existente. Nomes distinguem maiúsculas e minúsculas.

Os períodos se repetem anualmente no fuso `America/Sao_Paulo`. Um período de 28/12 a 03/01 cruza o Ano-Novo. O dia final dura até 23:59; 29/02 só é ativado em anos bissextos. A verificação acontece a cada minuto e ao iniciar o bot. O ícone só é reenviado ao Discord quando necessário. Se o bot estiver desligado, a atualização/restauração ocorre quando voltar. Durante um teste, o ícone temporário tem prioridade sobre o calendário; trocar ou remover o cadastro não encerra o teste, mas **Restaurar calendário** no painel encerra.

Para mudar o nome durante a festividade, inclua `server_name:Meu Servidor 🎄` em `/festivity set`. Informe o nome completo, incluindo os emojis. Sem essa opção, a festividade usa o nome padrão. O bot salva o nome atual antes da primeira troca, e você pode atualizar o padrão com `/festivity default server_name:Meu Servidor`. A prévia e o teste no painel também incluem o nome.

O ícone padrão é opcional. Use **Remover ícone padrão** no calendário ou `/festivity default remove_icon:true` para limpar o padrão. Sem um ícone padrão, o servidor fica sem ícone fora de festividades, aniversários e testes. Uma alteração manual no ícone será substituída pelo calendário na próxima verificação. O teste troca o ícone real e é visível para todos, e a prévia mostra a imagem privadamente.

Para testar, cadastre Natal em `/festivity panel`. Selecione a festividade e confira a prévia. No menu **Ações da prévia**, escolha **Aplicar teste por 2 min** ou **Escolher duração** para informar de 1 a 30 minutos. Em até um minuto após expirar o prazo, o bot retorna ao ícone previsto para aquele dia. Reiniciar durante o teste deve respeitar o prazo salvo. Execute `pnpm test:festivity` para validar regras de data, sobreposição, fuso e restauração.

## Cinema: organização privada, indicações e votação pública

O canal do cinema mostra a votação, o resultado e o filme em cartaz. Busca, seleção, prévias, revisão de indicações e confirmações são **mensagens privadas do Discord (ephemeral)**. A seleção só aparece para o público depois da confirmação de publicação.

Comece com `/cinema setup channel:#cinema voice:Sala-de-cinema` e abra `/cinema panel`. O menu **Seleção e indicações** reúne busca, seleção e fila de indicações. O menu **Votação** mostra as ações disponíveis para o estado atual. O bot e a organização precisam das permissões indicadas abaixo. Membros comuns podem indicar e votar.

### Fluxo de quem organiza

1. Use **Buscar filme**: digite o título ou o ID com `#` (por exemplo, `#157336`) no formulário, escolha o filme pelo ano e confira o cartaz privado antes de adicionar.
2. Em **Ver seleção**, confira os filmes e remova os que não quiser na próxima votação. Até 10 filmes; no mínimo 2 para votar.
3. Em **Analisar indicações**, veja cartaz, autor e comentário de cada sugestão. Aceitar coloca o filme na seleção privada; recusar registra a decisão. Nenhuma ação muda uma votação já aberta.
4. Em **Preparar votação**, informe o prazo (por exemplo, `2h` ou `1 dia`), a data e o horário da sessão. Revise os filmes e horários e clique em **Publicar votação** para abrir no canal público.
5. Após o prazo, o vencedor vira o cartaz fixado. Empate e ausência de votos aguardam sua escolha pelo menu **Escolher vencedor**. Encerrar ou cancelar antecipadamente pede confirmação privada.

Para operar em lote, use **Adicionar filmes em lote** e informe um título ou ID do TMDB com `#` por linha. Selecione os resultados que deseja incluir. Em **Remover filmes em lote**, marque os filmes e confirme a remoção. Essas ações ajustam a seleção de futuras votações.

A prévia de publicação expira em 10 minutos. Se a seleção ou os canais forem alterados nesse intervalo, é necessário preparar uma nova prévia para evitar publicar dados diferentes do que você conferiu. O prazo da votação começa ao confirmar, não ao abrir o formulário.

### Fluxo dos membros

Use `/cinema suggest` ou **Sugerir para uma próxima sessão** no cartaz público. A busca abre um formulário; depois de conferir o filme, o membro pode escrever um comentário sem spoilers e enviar a indicação. Tudo acontece em particular, sem publicar o filme no canal.

Em `/cinema suggestions`, membros acompanham suas indicações (aguardando análise, aceita na seleção ou não selecionada). A equipe autorizada do cinema vê a fila de pendências para analisar. Aceitar não garante que o filme estará na próxima sessão: a organização ainda pode editar a seleção antes de publicar a votação.

A fila aceita até 50 indicações pendentes por servidor e 5 por membro. Um filme só pode ser indicado uma vez por servidor; duplicatas recebem orientação privada, inclusive se já tiverem sido analisadas. Filmes já presentes na seleção não precisam de indicação. Decisões ficam salvas no Neon, sem DM automática.

### Comandos

Todos os nomes dos slash commands e das opções são em inglês; mensagens e formulários são em português.

| Comando                                              | Uso                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------- |
| `/cinema setup channel:#cinema voice:Sala-de-cinema` | Define canais existentes; a sala de voz é opcional.                       |
| `/cinema panel`                                      | Abre o painel privado da organização.                                     |
| `/cinema search`                                     | Abre formulário de busca; aceita título ou ID, como `query:Interestelar` ou `query:#157336`.             |
| `/cinema suggest`                                    | Qualquer membro pode buscar e indicar um filme.                           |
| `/cinema suggestions`                                | Acompanha suas indicações ou analisa a fila como organizador.             |
| `/cinema open`                                       | Abre o formulário de prazo/data e uma prévia antes de publicar.           |

As ações administrativas exigem acesso de organização do cinema, mesmo quando chamadas por botões, menus ou formulários antigos. O grupo `/cinema` fica visível a todos para permitir indicações. Cada controle privado pertence à pessoa que o abriu; permissões são verificadas novamente em cada ação.

### Configuração e funcionamento

Crie uma conta no [TMDB](https://www.themoviedb.org/settings/api) e obtenha o **API Read Access Token**. Configure `TMDB_READ_ACCESS_TOKEN` no `.env` e nos secrets do Render, depois reinicie o bot. Use o token Bearer de leitura, não a API key curta. Os demais recursos do bot continuam funcionando sem esse token. Aceitar indicações já salvas e votar não exigem novas consultas ao TMDB.

No formulário, informe a duração de 1 minuto a 7 dias, por exemplo `30min`, `2h 30min` ou `1 dia`. Preencha a data (`20/01/2027`) e o horário (`20:30`) em campos separados, no fuso **America/Sao_Paulo**. A sessão precisa ser depois do encerramento. O Discord exibe os horários no fuso de cada participante.

Cada membro tem um único voto e pode trocá-lo até o prazo. Os candidatos são copiados para a votação: editar a seleção ou aceitar uma indicação não altera votos em andamento. O encerramento roda a cada minuto e ao iniciar; votos após o prazo são rejeitados mesmo antes da atualização visual. Se o bot estava desligado, apura ao voltar. Falhas ao publicar/fixar são registradas e repetidas automaticamente; **Reenviar cartaz** em `/cinema panel` permite tentar novamente.

O vencedor anterior continua fixado até a próxima escolha concluída. Quando um vencedor é definido, o bot limpa toda a seleção para a próxima votação. Empates, votações sem votos e cancelamentos preservam a seleção até que haja um vencedor em uma votação. A data da sessão é informativa: este módulo não cria evento, não inicia transmissão nem administra a sala de voz. Rodar uma única instância evita publicações simultâneas.

O bot precisa de **Ver canal**, **Enviar mensagens**, **Inserir links**, **Ler histórico de mensagens** e **Fixar mensagens** no canal público. Pôsteres usam links do TMDB, sem baixar imagens para o Neon. Votos, candidatos, sugestões e prazos ficam salvos no banco.

### Como testar

1. Abra `/cinema panel`, busque dois filmes e confira que nada aparece no canal público.
2. Como membro sem cargo de organização, envie `/cinema suggest` e confira o retorno em `/cinema suggestions`.
3. Como organizador, analise a fila: aceitar deve incluir na seleção privada; recusar não deve incluir.
4. Prepare uma votação com prazo de **1 minuto** e sessão numa data futura. Nada aparece no canal até confirmar **Publicar votação**.
5. Vote pelo menu, troque o voto e aguarde até dois minutos. O vencedor deve aparecer fixado, com botão para indicar filmes para próximas sessões.
6. Teste empate com dois membros e ausência de votos com uma votação vazia; resolva pelo menu de escolha. Confira as confirmações de cancelamento/encerramento e a recuperação após reiniciar.

`pnpm test:cinema` valida apuração, privacidade dos preparativos, permissão dos controles, aceite/recusa, prévia de publicação e TMDB simulado. Os testes não enviam mensagens reais ao Discord.

Dados e imagens fornecidos pelo [TMDB](https://www.themoviedb.org/). Este produto usa a API TMDB, mas não é endossado ou certificado pelo TMDB. Atribuição aparece também nos cartazes.
