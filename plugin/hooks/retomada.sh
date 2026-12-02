#!/usr/bin/env bash
# retomada.sh: hook PreCompact. Salva o ponto de retomada da sessão antes de compactar.
# Precisa de Node (o resto do dev-area também); sem Node, não faz nada. Nunca trava o Claude.
command -v node >/dev/null 2>&1 || exit 0
node "$(dirname "${BASH_SOURCE[0]}")/retomada.mjs" salvar 2>/dev/null || true
exit 0
