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

Os comandos aparecem no Discord depois que o bot é iniciado e registrado no servidor. `/birthday` é restrito a administradores. Os exemplos abaixo usam nomes ilustrativos; selecione canais e usuários pelo menu de opções do Discord.

### Aniversários

| Comando | O que faz | Exemplo |
| --- | --- | --- |
| `/birthday set` | Registra ou atualiza seu aniversário. `day` e `month` são obrigatórios; `year` e `user` são opcionais. Se `user` não for informado, registra para quem executou o comando. | `/birthday set day:14 month:3 year:1998` |
| `/birthday list` | Lista os aniversários registrados. Pode filtrar por mês (1 a 12). | `/birthday list month:3` ou `/birthday list` |
| `/birthday remove` | Remove o aniversário de um usuário; por padrão, remove o seu. | `/birthday remove user:@Pessoa` |
| `/birthday channel` | Define o canal de texto onde serão publicados os avisos de aniversário. | `/birthday channel channel:#aniversarios` |

Para configurar avisos, defina o canal com `/birthday channel`. O agendamento inicia após o login do bot e envia os anúncios às **00:00 no fuso `America/Sao_Paulo`**, usando o canal configurado de cada servidor. Não é necessário definir `BIRTHDAY_CHANNEL_ID`. O bot precisa estar conectado nesse horário; anúncios perdidos enquanto estiver desligado não são recuperados automaticamente.

Para testar sem esperar meia-noite:

1. Execute `/birthday channel channel:#aniversarios` e confira se o bot pode visualizar e enviar mensagens no canal.
2. Cadastre uma data de teste, por exemplo `/birthday set day:14 month:3` (opcionalmente `user:@Pessoa`).
3. Execute `/birthday test day:14 month:3`. O bot usa a mesma rotina do agendamento, envia uma mensagem real identificada como `[TESTE 14/3]` e informa o resultado em uma resposta privada. O teste não dispara notificações de menção nem altera os cadastros.
4. Para testar os aniversários de hoje, execute apenas `/birthday test`. Restaure a data verdadeira após testar.

O comando de teste herda a restrição de administrador de `/birthday`. Só aniversariantes que ainda são membros do servidor recebem a mensagem. Reinicie o bot após atualizar o código para registrar o subcomando.

### Canais de voz temporários

O comando raiz é `/tempvoice`. Primeiro crie um sistema, depois configure templates e canais de entrada. Quando alguém entrar em um canal de entrada configurado, o bot cria uma sala temporária com base no template escolhido.

#### Sistemas

| Comando | O que faz | Exemplo |
| --- | --- | --- |
| `/tempvoice system create` | Abre um formulário para criar um sistema, escolher nome e categoria e definir o atraso para excluir uma sala vazia. | `/tempvoice system create` |
| `/tempvoice system list` | Lista os sistemas, categoria, atraso de exclusão e estado. | `/tempvoice system list` |
| `/tempvoice system edit` | Abre o formulário para editar nome, categoria ou atraso de um sistema existente. | `/tempvoice system edit name:Jogos` |
| `/tempvoice system enable` | Ativa um sistema desativado. | `/tempvoice system enable name:Jogos` |
| `/tempvoice system disable` | Desativa um sistema sem removê-lo. | `/tempvoice system disable name:Jogos` |
| `/tempvoice system delete` | Exclui um sistema e suas configurações relacionadas. | `/tempvoice system delete name:Jogos` |

#### Templates

| Comando | O que faz | Exemplo |
| --- | --- | --- |
| `/tempvoice template set` | Abre o formulário para configurar ou atualizar o nome-modelo, limite de usuários e bitrate. Tipos disponíveis: `GAMES` e `QUARTINHOS`. | `/tempvoice template set system:Jogos type:GAMES` |
| `/tempvoice template list` | Lista os templates definidos para um sistema. | `/tempvoice template list system:Jogos` |
| `/tempvoice template remove` | Remove um template de um sistema. | `/tempvoice template remove system:Jogos type:GAMES` |

#### Canais de entrada

| Comando | O que faz | Exemplo |
| --- | --- | --- |
| `/tempvoice join add` | Registra um canal de voz como entrada para criação de salas, associando sistema e tipo de template. | `/tempvoice join add system:Jogos channel:#Criar sala type:GAMES` |
| `/tempvoice join list` | Lista os canais de entrada. Pode filtrar por sistema. | `/tempvoice join list system:Jogos` ou `/tempvoice join list` |
| `/tempvoice join remove` | Desregistra um canal de entrada. | `/tempvoice join remove channel:#Criar sala` |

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

## Structures

- [Commands](https://constatic-docs.vercel.app/docs/discord/commands)
- [Responder](https://constatic-docs.vercel.app/docs/discord/responders)
- [Events](https://constatic-docs.vercel.app/docs/discord/events)

## Tasks and Features

- [ ] Create a private voice channel per user permissions. Based on a current playing game. Temporary and secure;
- [ ] Register events and automatic change icons in festive dates;
- [ ] Register and wish birthdays members;
- [ ] Programmer features;
- [ ] Music bot features;


## Controle das salas temporárias

A administração usa `/tempvoice system`, `/tempvoice template` e `/tempvoice join` e exige **Gerenciar canais**. O dono de uma sala usa o painel na conversa do canal de voz ou `/room panel` (resposta privada). Os botões só aceitam alterações do dono atual ou de moderadores com Gerenciar canais, inclusive após abrir formulários.

Novos templates GAMES começam abertos; QUARTINHOS começam fechados. No formulário `/tempvoice template set`, use `OPEN` (todos veem e entram), `CLOSED` (todos veem, dono e convidados entram) ou `HIDDEN` (só dono, convidados e moderação veem e entram). Templates e salas existentes são migrados como abertos. O bot aplica permissões explícitas de canal; permissões da categoria não são copiadas integralmente. Administradores e moderadores mantêm acesso.

| Controle | Funcionamento |
| --- | --- |
| Configurar | Nome de até 100 caracteres e limite inteiro 0–99 (0 = sem limite). |
| Privacidade | Muda entre aberta, fechada e oculta sem expulsar participantes atuais. |
| Convidar | Autoriza um membro e entrega o link do canal privadamente para compartilhar; não envia DM. |
| Revogar convite | Remove autorização; em sala restrita, desconecta o convidado presente. |
| Bloquear / Desbloquear | Bloqueado não vê nem entra e é desconectado; deve ser desbloqueado antes de receber convite. |
| Remover da sala | Desconecta sem bloquear; a pessoa pode voltar se tiver acesso. |
| Transferir dono | Escolhe uma pessoa presente. Controles abertos antes da transferência precisam ser reabertos. |

Quando o dono sai, o humano que está há mais tempo na sala assume. Após reinício, sem histórico de entrada, o menor ID desempata. Se só restarem bots, o dono registrado permanece. Quando a sala esvazia, a exclusão respeita o atraso do sistema e é cancelada se alguém voltar. Reinícios reconciliam registros, salas vazias e donos ausentes. Configurações e convidados duram só até a exclusão da sala.

Para detectar `{game}`, habilite o intent de presenças no bot e no Developer Portal; sem presença disponível, o nome usa “Jogando”. O nome não muda automaticamente depois da criação. Não use a mesma sala para dados confidenciais: administradores da plataforma mantêm acesso.

O bot precisa de **Ver canais**, **Conectar**, **Mover membros**, **Gerenciar canais**, **Gerenciar cargos/permissões**, **Enviar mensagens** e **Ler histórico de mensagens** na categoria/salas. Não é necessário conceder Administrador. O Discord limita a 100 permission overwrites por sala, incluindo cargos e convidados/bloqueados.

Testes automatizados: `pnpm test:tempvoice` (inclui build). Valide tipos com `pnpm check`.

Antes do deploy desta versão: `pnpm install --frozen-lockfile`, `pnpm exec prisma migrate deploy`, `pnpm build`. O build gera o cliente Prisma atualizado automaticamente. Não execute duas instâncias simultâneas do bot: as travas de criação são locais ao processo.

### Validação manual no Discord

1. Com dois membros e um moderador, crie um sistema e templates GAMES/QUARTINHOS; associe canais de entrada distintos.
2. Entre no canal GAMES: deve criar uma sala aberta e mover o dono. Abra `/room panel`, mude nome e limite.
3. Feche e depois oculte a sala: o segundo membro perde acesso; um convite entrega link privado e libera o acesso. Bloqueie, desbloqueie e revogue para conferir as restrições.
4. Remova um participante sem bloquear e confira que pode voltar numa sala aberta. Transfira o dono e tente enviar um formulário antigo: deve ser rejeitado.
5. Saia como dono com outra pessoa presente: ela assume. Esvazie e reentre antes do atraso: não deve excluir. Esvazie novamente e aguarde a exclusão.
6. Reinicie com uma sala vazia pendente de exclusão e outra ocupada sem o dono: deve limpar a primeira e transferir a segunda. Confirme que comandos de outro servidor não acessam essas configurações.

## Festividades: ícone automático do servidor

Todos os slash commands e opções têm nomes em inglês; descrições e respostas são em português. `/festivity` exige **Gerenciar servidor**, tanto para o administrador que executa quanto para o bot ao trocar o ícone. Os controles de voz agora usam `/room panel`.

| Comando | Funcionamento | Exemplo |
| --- | --- | --- |
| `/festivity default` | Salva o ícone padrão que será restaurado fora dos períodos festivos. | `/festivity default image:<anexo>` |
| `/festivity set` | Cadastra ou atualiza pelo nome uma festividade anual, com início e fim inclusivos. | `/festivity set name:Natal start:20/12 end:26/12 image:<anexo>` |
| `/festivity list` | Lista períodos cadastrados e eventual teste temporário ativo. | `/festivity list` |
| `/festivity preview` | Mostra privadamente a imagem salva, sem mudar o ícone do servidor. | `/festivity preview name:Natal` |
| `/festivity test` | Aplica o ícone por 1–30 minutos (padrão: 2), depois restaura o calendário. | `/festivity test name:Natal minutes:1` |
| `/festivity sync` | Encerra o teste e aplica imediatamente o ícone correto para hoje. | `/festivity sync` |
| `/festivity remove` | Remove a festividade e recalcula o ícone atual. | `/festivity remove name:Natal` |

Anexe imagens PNG ou JPEG estáticas de até 256 KB, preferencialmente quadradas com 512×512 pixels. As imagens são copiadas para o Neon, sem depender da validade da URL do anexo. Até 30 festividades por servidor; períodos sobrepostos são rejeitados. O mesmo nome atualiza um cadastro existente. Nomes distinguem maiúsculas e minúsculas.

Os períodos se repetem anualmente no fuso `America/Sao_Paulo`. Um período de 28/12 a 03/01 cruza o Ano-Novo. O dia final dura até 23:59; 29/02 só é ativado em anos bissextos. A verificação acontece a cada minuto e ao iniciar o bot. O ícone só é reenviado ao Discord quando necessário. Se o bot estiver desligado, a atualização/restauração ocorre quando voltar. Durante um teste, o ícone temporário tem prioridade sobre o calendário; trocar ou remover o cadastro não encerra o teste, mas `/festivity sync` encerra.

Configure o ícone padrão antes de começar. Se não houver padrão salvo, o primeiro cadastro copia o ícone atual do servidor como PNG; se não existir ícone, será necessário usar `/festivity default`. Uma alteração manual no ícone será substituída pelo calendário na próxima verificação. O teste troca o ícone real e é visível para todos, enquanto `preview` apenas mostra a imagem privadamente.

Para testar: salve o padrão, cadastre Natal, use `/festivity preview name:Natal` e depois `/festivity test name:Natal minutes:1`. Em até um minuto após expirar o prazo, deve voltar à festividade de hoje ou ao ícone padrão. Reiniciar durante o teste deve respeitar o prazo salvo. Execute `pnpm test:festivity` para validar regras de data, sobreposição, fuso e restauração sem modificar ícones reais.

## Cinema: seleção, votação e filme em cartaz

Configure um canal de texto e, opcionalmente, uma sala de voz na categoria que você deseja usar como cinema. Os comandos de organização `/cinema` exigem **Gerenciar servidor**. Os membros comuns votam pelo menu da mensagem pública, sem precisar dessa permissão.

Para pesquisar títulos e carregar pôsteres e informações em português, crie uma conta no [TMDB](https://www.themoviedb.org/settings/api) e obtenha o **API Read Access Token**. Defina `TMDB_READ_ACCESS_TOKEN` no `.env` local e nos secrets do Render. É o token Bearer de leitura, não a API key curta. Reinicie o processo depois de configurar. Os demais recursos do bot continuam funcionando sem esse token; as votações de filmes já salvos também não dependem de novas consultas ao TMDB.

| Comando | Função | Exemplo |
| --- | --- | --- |
| `/cinema setup` | Define canal de texto e sala de voz existentes. | `/cinema setup channel:#cinema voice:Sala-de-cinema` |
| `/cinema search` | Pesquisa títulos e abre menu privado para escolher a versão correta. Ao escolher, salva e publica o cartaz. | `/cinema search query:Interestelar` |
| `/cinema add` | Salva pelo ID do TMDB e publica um cartaz com sinopse, ano, duração e trailer quando disponíveis. | `/cinema add movie_id:157336` |
| `/cinema list` | Lista a seleção e os IDs para organizar a próxima votação. | `/cinema list` |
| `/cinema remove` | Remove da seleção futura. Votações já abertas e mensagens antigas não mudam. | `/cinema remove movie_id:157336` |
| `/cinema open` | Abre votação com todos os 2–10 filmes da seleção. `duration` é em minutos, de 1 a 10080 (7 dias). | `/cinema open duration:1440 session:2027-01-20 20:30` |
| `/cinema status` | Mostra a votação mais recente e sincroniza sua mensagem, repetindo publicação que falhou. | `/cinema status` |
| `/cinema close` | Encerra e apura imediatamente, sem aguardar o prazo. | `/cinema close` |
| `/cinema choose` | Resolve empate escolhendo um dos empatados; sem votos, aceita qualquer candidato daquela votação. | `/cinema choose movie_id:157336` |
| `/cinema cancel` | Cancela uma votação aberta ou aguardando escolha, mantendo o cartaz vencedor anterior. | `/cinema cancel` |

A data da sessão usa `AAAA-MM-DD HH:mm` no fuso **America/Sao_Paulo** e precisa ser posterior ao encerramento da votação. O Discord exibe horários no fuso de cada participante. A sessão é informativa nesta versão: não cria evento, não inicia transmissão e não marca o filme como assistido automaticamente.

Cada membro tem um único voto e pode trocá-lo até o prazo. No encerramento, a mensagem vira um cartaz com o vencedor e é fixada; só a fixação do cartaz anterior controlado pelo bot é removida. Empates não são sorteados e votações sem votos aguardam escolha manual. O vencedor anterior continua em cartaz até uma nova escolha concluída. A seleção é reutilizada nas votações seguintes: remova filmes assistidos manualmente. Cartazes usam links de imagens do TMDB, sem copiar imagens para o Neon.

Votos, candidatos, data e prazo ficam no Neon. Candidatos são copiados para a votação, então editar a seleção não altera votos em andamento. O encerramento roda a cada minuto e ao iniciar: se o bot estiver desligado no prazo, encerra ao voltar; votos após o prazo são rejeitados mesmo antes da atualização visual. Falhas ao publicar/fixar são registradas nos logs e repetidas automaticamente. Rode apenas uma instância do bot para evitar publicações simultâneas; os votos e a apuração também são serializados no banco.

Permissões necessárias no canal: **Ver canal**, **Enviar mensagens**, **Inserir links**, **Ler histórico de mensagens** e **Fixar mensagens**. A sala de voz e a transmissão são administradas por vocês; este módulo não modifica suas permissões.

Teste rápido: configure os canais, adicione dois filmes e abra uma votação de `duration:1`, com a sessão numa data futura. Vote pelo menu, troque o voto e aguarde até dois minutos para conferir o cartaz fixado. Para testar empate, dois membros votam em filmes diferentes; resolva com `choose`. Abra uma votação sem votos e encerre com `close` para testar a escolha manual. Reinicie durante uma votação para verificar a recuperação. Os testes automatizados (`pnpm test:cinema`) simulam TMDB e Discord; não substituem a validação com o token e participantes reais.

Dados e imagens fornecidos pelo [TMDB](https://www.themoviedb.org/). Este produto usa a API TMDB, mas não é endossado ou certificado pelo TMDB. Atribuição aparece também nos cartazes.
