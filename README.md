# Nemu Bot

Bot de Discord para celebrar aniversários, organizar sessões de cinema, personalizar o servidor em datas festivas e criar salas de voz temporárias.

## Comandos principais

| Recurso | Como usar |
| --- | --- |
| Aniversários | Use `/birthday set` para registrar sua data e `/birthday remove` para remover o cadastro. O `/birthday panel` configura o canal de avisos, a mensagem e o cargo temporário. Os avisos saem à meia-noite de São Paulo. |
| Cinema | Use `/cinema suggest` para indicar um filme e `/cinema suggestions` para acompanhar suas indicações. A equipe define o canal com `/cinema setup` e prepara a seleção e a votação em `/cinema panel`. |
| Salas temporárias | Configure o sistema com `/tempvoice system create`, o modelo com `/tempvoice template set` e o canal de entrada com `/tempvoice join add`. Ao entrar nesse canal, o membro ganha uma sala e um cartão com controles de configuração e acesso. Use `/room panel` para abrir o resumo privado. |
| Festividades | Use `/festivity panel` para gerenciar o calendário de nome e ícone do servidor. `/festivity set` cadastra uma data e `/festivity default` define o visual fora das festividades. |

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
