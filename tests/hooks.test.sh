#!/usr/bin/env bash
# Testa os hooks do painel: entradas JSON viram eventos válidos em painel-dados.js.
# Uso: bash tests/hooks.test.sh
set -u
raiz="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
H="$raiz/plugin/hooks"
export DEV_AREA_HOME; DEV_AREA_HOME="$(mktemp -d)"
falhas=0
ok()  { printf 'ok   %s\n' "$1"; }
nok() { printf 'FALHA %s\n' "$1"; falhas=$((falhas + 1)); }

envf="$DEV_AREA_HOME/env"
CLAUDE_ENV_FILE="$envf" bash "$H/inicio.sh" > "$DEV_AREA_HOME/ctx.txt" <<'EOF'
{"session_id":"abc-1","cwd":"C:\\Users\\tiago\\loja-api","hook_event_name":"SessionStart","source":"startup"}
EOF
bash "$H/evento.sh" prompt <<'EOF'
{"session_id":"abc-1","cwd":"C:\\Users\\tiago\\loja-api","prompt":"cria o PR da \"login\" em C:\\temp\ncom quebra"}
EOF
bash "$H/evento.sh" skill <<'EOF'
{"session_id":"abc-1","cwd":"C:\\Users\\tiago\\loja-api","tool_name":"Skill","tool_input":{"skill":"dev-area:pr"}}
EOF
bash "$H/evento.sh" agente+ <<'EOF'
{"session_id":"abc-1","agent_id":"ag1","agent_type":"dev-area:revisor"}
EOF
bash "$H/evento.sh" parou <<'EOF'
{"session_id":"x/../y z","cwd":"/home/t/dev-area"}
EOF
bash "$H/evento.sh" prompt <<'EOF'
{"session_id":"abc-1","prompt":"<task-notification>
<task-id>1</task-id>"}
EOF
# JSON malformado ou sem session_id não pode quebrar nada
printf 'lixo' | bash "$H/evento.sh" prompt && ok "entrada inválida sai com 0" || nok "entrada inválida"

grep -q 'DEV_AREA_PLUGIN=' "$envf" && grep -q 'DEV_AREA_DADOS=' "$envf" && ok "exporta variáveis" || nok "exporta variáveis"
grep -q '/dev-area:setup' "$DEV_AREA_HOME/ctx.txt" && ok "sem perfil sugere setup" || nok "sugere setup"
[ -f "$DEV_AREA_HOME/sessoes/xyz.log" ] && ok "session_id sanitizado" || nok "session_id sanitizado"

saida="$(node -e '
  global.window = {};
  eval(require("fs").readFileSync(process.argv[1], "utf8"));
  const ev = window.DEV_AREA.eventos;
  const p = ev.find((e) => e.e === "prompt");
  const fail = [];
  if (!ev.some((e) => e.e === "retomou")) fail.push("notificação não virou retomou");
  if (ev.filter((e) => e.e === "prompt").length !== 1) fail.push("notificação contou como prompt");
  if (ev.length !== 6) fail.push("esperava 6 eventos, veio " + ev.length);
  if (p.v !== "cria o PR da \"login\" em C:\\temp\ncom quebra") fail.push("prompt: " + JSON.stringify(p.v));
  if (p.cwd !== "C:\\Users\\tiago\\loja-api") fail.push("cwd: " + JSON.stringify(p.cwd));
  if (!ev.some((e) => e.e === "skill" && e.v === "dev-area:pr")) fail.push("skill");
  if (!ev.some((e) => e.e === "agente+" && e.id === "ag1")) fail.push("agente");
  console.log(fail.join("; "));
' "$DEV_AREA_HOME/painel-dados.js" 2>&1)"
[ -z "$saida" ] && ok "painel-dados.js válido e fiel" || nok "painel-dados.js: $saida"

# Com perfil, o contexto traz o perfil geral
mkdir -p "$DEV_AREA_HOME/dados/perfil" && echo "REGRA-DO-PERFIL" > "$DEV_AREA_HOME/dados/perfil/geral.md"
echo '{"session_id":"p1"}' | bash "$H/inicio.sh" | grep -q REGRA-DO-PERFIL && ok "injeta perfil geral" || nok "injeta perfil geral"

rm -rf "$DEV_AREA_HOME"
[ "$falhas" -eq 0 ] && echo "tudo ok" || { echo "$falhas falha(s)"; exit 1; }
