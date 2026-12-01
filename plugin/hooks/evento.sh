#!/usr/bin/env bash
# evento.sh <tipo>: lê o JSON do hook no stdin, anota uma linha no log da sessão
# (~/.dev-area/sessoes/<sessão>.log) e regenera os dados do painel.
# Tipos: inicio, prompt, skill, agente+, agente-, aviso, parou, fim.
# Hook nunca pode travar o Claude: qualquer problema sai com 0 e sem saída.
set -u
tipo="${1:-}"
AREA="${DEV_AREA_HOME:-$HOME/.dev-area}"
dir="$AREA/sessoes"
mkdir -p "$dir" 2>/dev/null || exit 0
json="$(cat 2>/dev/null || true)"

# campo <chave>: valor de uma chave string do JSON, ainda escapado (pronto para virar string JSON de novo).
campo() {
  printf '%s' "$json" | tr -d '\n\r' \
    | grep -oE "\"$1\"[[:space:]]*:[[:space:]]*\"([^\"\\\\]|\\\\.)*\"" | head -n 1 \
    | sed -E "s/^\"$1\"[[:space:]]*:[[:space:]]*\"//; s/\"\$//"
}

sid="$(campo session_id | tr -cd 'A-Za-z0-9_-')"
[ -n "$sid" ] || exit 0

case "$tipo" in
  prompt)  v="$(campo prompt)" ;;
  skill)   v="$(campo skill)" ;;
  agente+) v="$(campo agent_type)" ;;
  agente-) v="$(campo agent_type)" ;;
  aviso)   v="$(campo message)" ;;
  *)       v="" ;;
esac
# Notificações do próprio Claude Code (ex.: subagente em background terminou) chegam como prompt:
# não são pedido do usuário, então só marcam que a sessão voltou a trabalhar.
if [ "$tipo" = prompt ] && [ "${v#<}" != "$v" ]; then tipo=retomou; v=""; fi
# Prompts longos: o painel só mostra o começo.
[ "${#v}" -le 400 ] || v="${v:0:400}"
# Corte pode deixar uma barra solta no fim, o que quebraria a string.
v="$(printf '%s' "$v" | sed -E 's/\\u[0-9a-fA-F]{0,3}$//')"
while [ "${v%\\}" != "$v" ]; do v="${v%\\}"; done

printf '{"t":%s,"e":"%s","sid":"%s","cwd":"%s","v":"%s","id":"%s"}\n' \
  "$(date +%s)" "$tipo" "$sid" "$(campo cwd)" "$v" "$(campo agent_id | tr -cd 'A-Za-z0-9_-')" \
  >> "$dir/$sid.log" 2>/dev/null

bash "$(dirname "${BASH_SOURCE[0]}")/../scripts/painel.sh" >/dev/null 2>&1 || true
exit 0
