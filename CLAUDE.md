# dev-area

Plugin do Claude Code (marketplace na raiz, plugin em `plugin/`). Ver `README.md`.

## Regras do projeto
- Tudo em pt-BR (skills, perfis, tela, docs).
- Skills curtas e acionáveis; o que varia por pessoa vai para `plugin/perfil-base/`, não para a skill.
- Hooks nunca podem travar o Claude: sempre `exit 0`, sem saída (exceto o contexto do `inicio.sh`), rápidos, bash + coreutils
  e funcionando no Git Bash do Windows. Exceção: `retomada.mjs` (PreCompact) usa Node via `retomada.sh`, que não faz nada sem Node.
- A tela (`plugin/app`) é Node + `@anthropic-ai/claude-agent-sdk`, com o front em Next.js (App Router) em `plugin/app/tela/`:
  - `tela/app/`: rotas (páginas e route handlers em `app/api/`).
  - `tela/modules/<página>/components/`: componentes de cada página; `tela/components/`: compartilhados.
  - `tela/lib/`: cliente da API, estado, formatação, markdown. `tela/server/`: `nucleo.ts` e `http.ts`.
  - Route handlers nunca importam módulos de back (`plugin/app/*.mjs`): leem o núcleo (`plugin/app/nucleo.mjs`, em `globalThis.__devarea`).
  - Build: `cd plugin/app && npm run build:tela` (gera `tela-dist/`, ignorado no git; o GitHub Action `tela.yml` builda e commita na `main`).
  - Dev: `DEV_AREA_TELA_DEV=1 node server.mjs` usa `next dev` em `tela/`.
  - A tela antiga (`plugin/app/web/`) é servida em `/antiga/` até a remoção numa spec futura.
- O servidor só escuta em 127.0.0.1 e exige o cookie de acesso; nunca afrouxe isso.
- Subagentes do plugin são referenciados com prefixo: `dev-area:<agente>`.
- Nada de atribuição de IA em commits/PRs.

## Testes
```bash
node --test tests/*.test.cjs && bash tests/hooks.test.sh
claude plugin validate .
```
`codex-agente*.test.cjs` têm 7 falhas conhecidas no Windows (já existiam no dev-brain).

## extras/
Legado do dev-brain (Habblaud, VS Code, `brain`/`project`, setup de máquina). Não faz parte da instalação
e os scripts ainda esperam o layout antigo; mexa só se for revivê-los.
