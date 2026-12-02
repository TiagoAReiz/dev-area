# dev-area

Plugin do Claude Code (marketplace na raiz, plugin em `plugin/`). Ver `README.md`.

## Regras do projeto
- Tudo em pt-BR (skills, perfis, tela, docs).
- Skills curtas e acionáveis; o que varia por pessoa vai para `plugin/perfil-base/`, não para a skill.
- Hooks nunca podem travar o Claude: sempre `exit 0`, sem saída (exceto o contexto do `inicio.sh`), rápidos, bash + coreutils
  e funcionando no Git Bash do Windows. Exceção: `retomada.mjs` (PreCompact) usa Node via `retomada.sh`, que não faz nada sem Node.
- A tela (`plugin/app`) é Node puro + `@anthropic-ai/claude-agent-sdk`; o front é HTML/CSS/JS sem build.
  O servidor só escuta em 127.0.0.1 e exige o cookie de acesso; nunca afrouxe isso.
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
