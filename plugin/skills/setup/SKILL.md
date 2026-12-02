---
name: setup
description: Configuração inicial do dev-area num computador - cria a pasta de dados (perfil + memória), copia o perfil base, personaliza com uma conversa curta, opcionalmente sincroniza com um repo git privado e confere gh, git e a extensão Claude in Chrome. Use quando o usuário rodar /dev-area:setup, instalar o dev-area num PC novo, ou quando o perfil não existir.
---

# Setup do dev-area

Idempotente: rodar de novo nunca sobrescreve o que o usuário já tem. Mostre um resumo no fim.

## 1. Pasta de dados

`$DEV_AREA_DADOS` (padrão `~/.dev-area/dados`) guarda o **perfil** (`perfil/`) e a **memória dos projetos** (`<projeto>/`).

1. Se já for um repo git, `git -C "$DEV_AREA_DADOS" pull --ff-only` e vá para o passo 2.
2. Pergunte se o usuário já tem um repo privado com esses dados (de outro PC, ou a memória antiga do dev-brain,
   ex.: `<usuario>/dev-brain-memory`). Se sim, clone em `$DEV_AREA_DADOS` (se a pasta já existir com arquivos,
   clone ao lado e mescle sem sobrescrever).
3. Se não, crie a pasta e um `README.md` de índice ("# Memória por projeto" + seção "## Projetos").
   Ofereça transformar em repo privado para sincronizar entre PCs:
   `git init`, `gh repo create <usuario>/dev-area-dados --private --source "$DEV_AREA_DADOS" --push`. Só com "ok".

## 2. Perfil

Para cada arquivo de `$DEV_AREA_PLUGIN/perfil-base/` que **não** existir em `$DEV_AREA_DADOS/perfil/`, copie.
Depois, uma conversa curta (agrupe as perguntas, proponha os padrões da base como resposta):
- idioma e tom das respostas;
- PR: idioma, padrão de branch/commit, draft ou não, reviewers;
- GMUD: onde abre (Jira? URL da fila), se já tem um modelo (pode colar um exemplo antigo);
- mensagens: quais apps usa e o tom em cada um.
Grave as respostas nos arquivos do perfil, mostrando o diff. O que ficar sem resposta continua com a base:
cada padrão aprende mais no primeiro uso (`/dev-area:adaptar`).

## 3. Compactação no terminal

O Claude Code compacta 33 mil tokens antes do fim da janela de autocompact. Ofereça (com "ok") compactar em 75% no
terminal: em `~/.claude/settings.json`, `"autoCompactWindow": 783000` para modelos de 1M (ajuste a conta se o usuário usa
janela de 200k: `183000`). Faça backup do arquivo antes. A tela já controla isso sozinha (medidor de contexto).
O ponto de retomada (hook PreCompact) funciona nos dois casos, sem configurar nada.

## 4. Ambiente (só verifica, não instala sem perguntar)

- `git --version`, `git config --global user.name/user.email`
- `gh auth status` (PRs): se faltar, peça para o usuário rodar `! gh auth login`
- `node --version` (**obrigatório**, 18+: a tela, o time de agentes e o `spec-check` rodam nele). Sem Node: `winget install OpenJS.NodeJS.LTS` / `brew install node`, com "ok".
- Claude in Chrome (GMUD e mensagens): tente carregar as ferramentas `mcp__claude-in-chrome__*` com o ToolSearch
  e chamar `tabs_context_mcp`. Sem extensão: indique https://claude.ai/chrome e que é só para os padrões de navegador.

## 5. Fechar

1. Abra a tela e crie o atalho: `node "$DEV_AREA_PLUGIN/app/abrir.mjs" --atalho` (a tela é o jeito principal de usar o dev-area no dia a dia).
2. Resumo: o que foi criado, o que ficou pendente, e "use o atalho dev-area na área de trabalho".
3. Se `$DEV_AREA_DADOS` é repo git, commite o perfil (`perfil: setup inicial`) e dê push com "ok".
