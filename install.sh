#!/usr/bin/env bash
# Instala (ou atualiza) o dev-area no Claude Code - Linux, macOS e WSL.
# Uso:  curl -fsSL https://raw.githubusercontent.com/TiagoAReiz/dev-area/main/install.sh | bash
set -euo pipefail
fonte="${1:-TiagoAReiz/dev-area}"

if ! command -v claude >/dev/null 2>&1; then
  echo "Claude Code não encontrado. Instale antes: https://claude.com/claude-code" >&2
  exit 1
fi
if claude plugin marketplace list 2>/dev/null | grep -q 'dev-area'; then
  echo "Atualizando o marketplace dev-area..."
  claude plugin marketplace update dev-area
else
  echo "Adicionando o marketplace $fonte..."
  claude plugin marketplace add "$fonte"
fi
claude plugin install dev-area@dev-area || claude plugin update dev-area@dev-area

echo
echo "Pronto. Abra o Claude Code e rode /dev-area:setup (só na primeira vez)."
echo "Depois: /dev-area:inicio para ver o que dá pra fazer, /dev-area:painel para o painel."
