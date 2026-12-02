#!/usr/bin/env node
// vigia.mjs: cria e gerencia vigias da tela do dev-area a partir do terminal.
//   node vigia.mjs criar --tipo pr --pr 12 --quando aprovado --entao "roda os testes e2e" [--pasta .] [--titulo ...]
//   node vigia.mjs criar --tipo ci --branch main --quando terminou
//   node vigia.mjs criar --tipo comando --comando "curl -sf http://localhost:3000/health" --quando sucesso --entao "..."
//   node vigia.mjs criar --tipo claude --verificar "canal #deploys no Slack" --condicao "alguém aprovar o deploy" --entao "..."
//   node vigia.mjs listar | cancelar <id> | checar <id>
// Quando dispara, a instrução vai para a conversa da tela de onde veio (DEV_AREA_CONVERSA) ou abre uma nova na pasta.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AREA = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
const PORTA = process.env.DEV_AREA_PORTA || 4848;
const BASE = `http://127.0.0.1:${PORTA}`;
const [cmd, ...resto] = process.argv.slice(2);

const flags = {};
const posicionais = [];
for (let i = 0; i < resto.length; i++) {
  if (resto[i].startsWith('--')) {
    const k = resto[i].slice(2);
    const prox = resto[i + 1];
    if (prox === undefined || prox.startsWith('--')) flags[k] = true; else { flags[k] = prox; i++; }
  } else posicionais.push(resto[i]);
}

async function garantirServidor() {
  try { if ((await fetch(`${BASE}/api/saude`)).ok) return; } catch { /* fora do ar */ }
  const abrir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'abrir.mjs');
  spawnSync(process.execPath, [abrir, '--sem-janela'], { stdio: 'ignore' });
}
async function api(metodo, rota, corpo) {
  await garantirServidor();
  const token = fs.readFileSync(path.join(AREA, 'app', 'token'), 'utf8').trim();
  const r = await fetch(`${BASE}${rota}`, { method: metodo, headers: { cookie: `devarea_${PORTA}=${token}`, 'content-type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { console.error(`Erro: ${j.erro || r.status}`); process.exit(1); }
  return j;
}
const linha = (v) => `[${v.id}] ${v.titulo} · ${v.estado} · ${v.situacao}${v.entao ? `\n    então: ${v.entao}` : ''}`;

if (cmd === 'criar') {
  const { vigia } = await api('POST', '/api/vigias', {
    tipo: flags.tipo, quando: flags.quando, acao: flags.acao, metodo: flags.metodo, entao: flags.entao === true ? '' : flags.entao, titulo: flags.titulo,
    intervalo: flags.intervalo ? Number(flags.intervalo) : undefined, repetir: !!flags.repetir, horas: flags.horas ? Number(flags.horas) : undefined,
    alvo: { pr: flags.pr, repo: flags.repo, run: flags.run, branch: flags.branch, comando: flags.comando, texto: flags.texto,
      verificar: flags.verificar, condicao: flags.condicao, script: flags.script, filtro: flags.filtro },
    conversa: process.env.DEV_AREA_CONVERSA || undefined,
    pasta: path.resolve(flags.pasta || process.cwd()),
  });
  console.log(`Vigia criado (aparece na tela do dev-area, em "Vigiando"):\n${linha(vigia)}`);
} else if (cmd === 'listar') {
  const { vigias } = await api('GET', '/api/vigias');
  console.log(vigias.length ? vigias.map(linha).join('\n') : 'Nenhum vigia.');
} else if (cmd === 'cancelar' && posicionais[0]) {
  await api('DELETE', `/api/vigias/${posicionais[0]}`);
  console.log('Vigia cancelado.');
} else if (cmd === 'checar' && posicionais[0]) {
  const { vigia } = await api('POST', `/api/vigias/${posicionais[0]}/checar`);
  console.log(linha(vigia));
} else {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 9).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(cmd ? 2 : 0);
}
