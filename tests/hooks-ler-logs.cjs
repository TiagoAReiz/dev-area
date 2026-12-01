// Usado por hooks.test.sh: confere os eventos gravados pelos hooks. Imprime as falhas (vazio = ok).
const fs = require('fs');
const path = require('path');
const dir = process.argv[2];
const ev = fs.readdirSync(dir).filter((f) => f.endsWith('.log'))
  .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)));
const p = ev.find((e) => e.e === 'prompt');
const fail = [];
if (!ev.some((e) => e.e === 'retomou')) fail.push('notificação não virou retomou');
if (ev.filter((e) => e.e === 'prompt').length !== 1) fail.push('notificação contou como prompt');
if (ev.length !== 6) fail.push(`esperava 6 eventos, veio ${ev.length}`);
const BS = String.fromCharCode(92); // barra invertida
const NL = String.fromCharCode(10);
if (p.v !== 'cria o PR da "login" em C:' + BS + 'temp' + NL + 'com quebra') fail.push('prompt: ' + JSON.stringify(p.v));
if (p.cwd !== ['C:', 'Users', 'tiago', 'loja-api'].join(BS)) fail.push('cwd: ' + JSON.stringify(p.cwd));
if (!ev.some((e) => e.e === 'skill' && e.v === 'dev-area:pr')) fail.push('skill');
if (!ev.some((e) => e.e === 'agente+' && e.id === 'ag1')) fail.push('agente');
console.log(fail.join('; '));
