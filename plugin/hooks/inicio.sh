#!/usr/bin/env bash
# inicio.sh: hook SessionStart do dev-area.
# 1) exporta DEV_AREA_PLUGIN e DEV_AREA_DADOS para os comandos da sessão;
# 2) registra a sessão (a tela do dev-area mostra as sessões do terminal);
# 3) imprime o contexto curto que o Claude recebe (o que existe + perfil geral do usuário).
set -u
raiz="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AREA="${DEV_AREA_HOME:-$HOME/.dev-area}"
dados="${DEV_AREA_DADOS:-$AREA/dados}"

# No Windows (Git Bash) o caminho no formato C:/... funciona no bash, no node e nas ferramentas do Claude.
nativo() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi; }
raiz_n="$(nativo "$raiz")"
dados_n="$(nativo "$dados")"

if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  {
    printf 'export DEV_AREA_PLUGIN="%s"\n' "$raiz_n"
    printf 'export DEV_AREA_DADOS="%s"\n' "$dados_n"
  } >> "$CLAUDE_ENV_FILE" 2>/dev/null || true
fi

cat 2>/dev/null | bash "$raiz/hooks/evento.sh" inicio >/dev/null 2>&1 || true

cat <<EOF
[dev-area] ativo. Plugin: $raiz_n | Seus dados (perfil + memória dos projetos): $dados_n
Nos comandos de shell use \$DEV_AREA_PLUGIN e \$DEV_AREA_DADOS (já exportadas; se vierem vazias, use os caminhos acima).
Padrões (skills dev-area:*): inicio (menu), brainstorm, arquitetura, implementar, pr, pr-acompanhar, gmud, responder, memoria, kickoff, vigiar, tela, adaptar, setup.
Antes de executar um padrão, leia o perfil dele em $dados_n/perfil/<padrão>.md, se existir: o perfil do usuário manda sobre a base da skill.
EOF

if [ -f "$dados/perfil/geral.md" ]; then
  printf '\n--- Perfil geral do usuário (%s/perfil/geral.md) ---\n' "$dados_n"
  cat "$dados/perfil/geral.md"
else
  printf '\nPerfil ainda não configurado. Na primeira oportunidade (uma vez só), sugira rodar /dev-area:setup.\n'
fi
exit 0
