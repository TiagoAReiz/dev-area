#!/usr/bin/env bash
# painel.sh [--abrir]: regenera ~/.dev-area/painel-dados.js a partir dos logs das sessões.
# Com --abrir, copia o painel.html do plugin para ~/.dev-area/ e abre no navegador.
# Sem servidor: o painel é um arquivo local que recarrega os dados sozinho a cada poucos segundos.
set -u
raiz="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AREA="${DEV_AREA_HOME:-$HOME/.dev-area}"
dir="$AREA/sessoes"
mkdir -p "$dir"

# Logs de sessões paradas há mais de 2 dias saem do painel.
find "$dir" -name '*.log' -mtime +2 -delete 2>/dev/null || true

tmp="$AREA/.painel-dados.js.$$"
{
  printf 'window.DEV_AREA = { gerado: %s, eventos: [\n' "$(date +%s)"
  for f in "$dir"/*.log; do
    [ -f "$f" ] || continue
    sed 's/$/,/' "$f"
  done
  printf ']};\n'
} > "$tmp" && mv -f "$tmp" "$AREA/painel-dados.js"

[ "${1:-}" = "--abrir" ] || exit 0

cp -f "$raiz/painel/painel.html" "$AREA/painel.html"
arq="$AREA/painel.html"
if command -v cygpath >/dev/null 2>&1; then          # Windows (Git Bash)
  powershell.exe -NoProfile -Command "Start-Process '$(cygpath -w "$arq")'" >/dev/null 2>&1
elif command -v wslpath >/dev/null 2>&1; then         # WSL
  powershell.exe -NoProfile -Command "Start-Process '$(wslpath -w "$arq")'" >/dev/null 2>&1
elif command -v open >/dev/null 2>&1 && [ "$(uname -s)" = Darwin ]; then
  open "$arq"
elif command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$arq" >/dev/null 2>&1 &
fi
printf 'Painel: %s\n' "$arq"
