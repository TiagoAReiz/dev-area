---
name: memoria
description: Cria ou atualiza a memória de um projeto no dev-area ($DEV_AREA_DADOS/<projeto>/ - README, arquitetura, decisões, estado atual, roadmap, specs) e o CLAUDE.md do repo que aponta para ela. Use quando o usuário rodar /dev-area:memoria, pedir para "lembrar disso", "salvar onde paramos", criar memória de um projeto, ou no fim de uma sessão em que algo relevante mudou.
---

# Memória do projeto

Layout: `$DEV_AREA_DADOS/<projeto>/` com `README.md`, `arquitetura.md`, `decisoes.md`, `estado-atual.md`,
`roadmap.md` e `specs/`. Índice em `$DEV_AREA_DADOS/README.md`. Modelos em `$DEV_AREA_PLUGIN/templates/`.

## Criar (projeto sem memória)

1. `<projeto>` = nome do repo em minúsculas com hífens (confirme com o usuário). Aborte se `$DEV_AREA_DADOS/<projeto>` já existir.
2. Copie `$DEV_AREA_PLUGIN/templates/memory/*.md.tpl` para `$DEV_AREA_DADOS/<projeto>/` sem o `.tpl`,
   trocando `{{NOME}}` pelo projeto e `{{DATA}}` por hoje (AAAA-MM-DD). Crie `specs/.gitkeep`.
3. No repo do projeto, crie `CLAUDE.md` a partir de `templates/CLAUDE.md.tpl` (mesmas trocas).
   Se já existir um `CLAUDE.md`, **não sobrescreva**: acrescente só a seção "Memória do projeto" no fim, mostrando o diff.
4. Acrescente ao índice: `- [<projeto>](<projeto>/README.md): <1 linha>`.
5. Se o repo já tem código, ofereça preencher agora com `kickoff` (conversa) ou `arquitetura` (leitura do código).

Projetos antigos do dev-brain: se o `CLAUDE.md` citar `$DEV_BRAIN_HOME/memory/<projeto>/`, é a mesma memória,
agora em `$DEV_AREA_DADOS/<projeto>/`. Ofereça trocar o caminho no `CLAUDE.md`.

## Atualizar

- `estado-atual.md`: sobrescreva (não acumule): em andamento, bloqueios, próximo passo, data.
- `decisoes.md`: uma entrada por decisão nova, mais recente no topo, com alternativas descartadas.
- `roadmap.md`: marque marcos concluídos, inclua novos.
- Se a memória contradisser o código, o código vence: corrija a memória.
Mostre o diff antes de gravar.

## Salvar

Se `$DEV_AREA_DADOS` for repo git: `git -C "$DEV_AREA_DADOS" add <projeto> README.md && git -C "$DEV_AREA_DADOS" commit -m "memory(<projeto>): <resumo>"`
e ofereça o push. Não sendo repo, só grave e lembre que o `setup` pode sincronizar entre PCs.
