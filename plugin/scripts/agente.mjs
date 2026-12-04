#!/usr/bin/env node
// agente: manda uma tarefa para outra IA (Codex ou Gemini) rodar sozinha num repo e devolve uma linha de JSON.
// Uso: node agente.mjs --ia codex|gemini [--repo DIR] [--escrever] [--modelo M] [--continuar SESSAO] [--] [prompt | -]
// Sem prompt (ou "-"), lê do stdin. Diagnóstico vai para o stderr.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));

export function lerArgs(argv) {
  const o = { ia: null, repo: process.cwd(), escrever: false, modelo: null, continuar: null, prompt: null };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { pos.push(...argv.slice(i + 1)); break; }
    if (a === '--escrever') o.escrever = true;
    else if (['--ia', '--repo', '--modelo', '--continuar'].includes(a)) {
      const v = argv[++i];
      if (!v || v.startsWith('--')) return { erro: `${a} exige um valor` };
      if (a === '--ia') o.ia = v; else if (a === '--repo') o.repo = path.resolve(v); else if (a === '--modelo') o.modelo = v; else o.continuar = v;
    } else if (a === '-' || !a.startsWith('-')) pos.push(a);
    else return { erro: `opção desconhecida: ${a}` };
  }
  if (!['codex', 'gemini'].includes(o.ia)) return { erro: '--ia deve ser codex ou gemini' };
  if (pos.length > 1) return { erro: 'informe um único prompt (use aspas ou o stdin)' };
  if (pos[0] && pos[0] !== '-') o.prompt = pos[0];
  return { opcoes: o };
}

function alterados(repo, antes) {
  try {
    const depois = execFileSync('git', ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' });
    const ja = new Set(antes.split('\n'));
    return depois.split('\n').filter((l) => l && !ja.has(l)).map((l) => l.slice(3).replace(/^.* -> /, ''));
  } catch { return []; }
}

async function main() {
  const { opcoes: o, erro } = lerArgs(process.argv.slice(2));
  const sair = (codigo, r) => { process.stdout.write(`${JSON.stringify(r)}\n`); process.exit(codigo); };
  if (erro) sair(2, { status: 'uso', resumo: erro });
  if (o.prompt == null) o.prompt = fs.readFileSync(0, 'utf8');
  if (!o.prompt.trim()) sair(2, { status: 'uso', resumo: 'prompt vazio' });
  let antes = '';
  try { antes = execFileSync('git', ['-C', o.repo, 'status', '--porcelain'], { encoding: 'utf8' }); }
  catch { if (o.escrever) sair(2, { status: 'uso', resumo: '--escrever exige um repositório git' }); }
  const { executar, estadoContas, aoExecutar } = await import(pathToFileURL(path.join(AQUI, '..', 'app', 'ias.mjs')).href);
  // conta a execução no painel de limites da tela (mesmo arquivo que o servidor usa)
  try {
    const { RegistroUso } = await import(pathToFileURL(path.join(AQUI, '..', 'app', 'limites.mjs')).href);
    const area = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
    const reg = new RegistroUso({ arquivo: path.join(area, 'app', 'limites.json') });
    aoExecutar((ia, r) => reg.anotar(ia, r));
  } catch { /* sem registro */ }
  const contas = await estadoContas();
  if (!contas[o.ia]?.instalado) sair(3, { status: 'indisponivel', resumo: `${o.ia} não está instalado (abra Contas na tela do dev-area)` });
  if (contas[o.ia].logado === false) sair(3, { status: 'indisponivel', resumo: `${o.ia} não está logado (abra Contas na tela do dev-area)` });
  const inicio = Date.now();
  const r = await executar(o.ia, { prompt: o.prompt, pasta: o.repo, sessao: o.continuar, escrever: o.escrever, modelo: o.modelo,
    aoEvento: (ev) => { if (ev.k === 'ferramenta') process.stderr.write(`[${o.ia}] ${ev.nome}\n`); } });
  sair(r.ok ? 0 : 1, {
    status: r.ok ? 'ok' : 'falhou', ia: o.ia, sessao: r.sessao, resumo: (r.ok ? r.texto : r.erro || r.texto || '').slice(0, 20000),
    arquivos: o.escrever ? alterados(o.repo, antes) : [], duracao_s: Math.round((Date.now() - inicio) / 100) / 10,
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
