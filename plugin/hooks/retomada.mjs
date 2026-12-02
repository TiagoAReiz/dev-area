#!/usr/bin/env node
// retomada.mjs: hook PreCompact do dev-area. Antes de compactar, monta um "ponto de retomada" a partir do
// histórico (transcript) e grava em ~/.dev-area/retomada/<sessão>.md. Depois da compactação, o hook de
// início (inicio.sh, source=compact) injeta esse arquivo, e o Claude continua exatamente de onde estava.
// Hook nunca pode travar o Claude: qualquer erro sai com 0 e sem saída.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const AREA = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
const corta = (s, n) => { const t = String(s ?? '').replace(/\s+\n/g, '\n').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

function lerEntrada() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

function linhasDoTranscript(arq) {
  try {
    return fs.readFileSync(arq, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

const textoDe = (content) => (typeof content === 'string' ? content
  : Array.isArray(content) ? content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : '');

export function montar({ transcript, cwd, sessao, trigger }) {
  const todos = linhasDoTranscript(transcript);
  // só o trecho desde a última compactação: o que veio antes já está no resumo dela
  let inicio = 0;
  todos.forEach((e, i) => { if (e.type === 'system' && e.subtype === 'compact_boundary') inicio = i + 1; });
  const ev = todos.slice(inicio);
  // tarefas em segundo plano que já avisaram que terminaram (<task-notification> com o tool-use-id)
  // (ou que foram paradas com TaskStop: liga o id da tarefa ao tool_use que a criou)
  const terminadas = new Set();
  const tarefaParaTool = new Map();
  const tarefasParadas = new Set();
  for (const e of todos) {
    const c = e.message?.content;
    if (e.type === 'user') {
      const t = textoDe(c);
      if (t.includes('<task-notification>')) {
        for (const m of t.matchAll(/<tool-use-id>([^<]+)<\/tool-use-id>/g)) terminadas.add(m[1].trim());
        for (const m of t.matchAll(/<task-id>([^<]+)<\/task-id>/g)) tarefasParadas.add(m[1].trim());
      }
      if (Array.isArray(c)) for (const b of c) {
        if (b.type !== 'tool_result') continue;
        const m = textoDe(b.content).match(/with ID: ([A-Za-z0-9_-]+)/) || String(b.content || '').match(/with ID: ([A-Za-z0-9_-]+)/);
        if (m) tarefaParaTool.set(m[1], b.tool_use_id);
      }
    } else if (Array.isArray(c)) {
      for (const b of c) if (b.type === 'tool_use' && (b.name === 'TaskStop' || b.name === 'KillShell')) tarefasParadas.add(String(b.input?.task_id || b.input?.shell_id || ''));
    }
  }
  for (const id of tarefasParadas) if (tarefaParaTool.has(id)) terminadas.add(tarefaParaTool.get(id));
  // só a conversa principal (subagentes têm isSidechain)
  const principais = ev.filter((e) => !e.isSidechain && (e.type === 'user' || e.type === 'assistant'));
  const pedidos = [];
  let ultimaResposta = '';
  let plano = null;
  const arquivos = new Map();
  const comandos = [];
  const agentes = new Map(); // tool_use_id -> descrição (Agent/Task sem resultado ainda)
  const segundoPlano = [];
  for (const e of principais) {
    const c = e.message?.content;
    if (e.type === 'user') {
      if (Array.isArray(c)) for (const b of c) if (b.type === 'tool_result') agentes.delete(b.tool_use_id);
      const t = textoDe(c);
      // pedido de verdade do usuário (não notificação de tarefa, não resultado de ferramenta, não nota da tela)
      if (t && !t.startsWith('<') && !/^\(Nota da tela/.test(t) && !e.isMeta) pedidos.push({ t: e.timestamp, texto: t });
    } else if (Array.isArray(c)) {
      for (const b of c) {
        if (b.type === 'text' && b.text.trim()) ultimaResposta = b.text;
        if (b.type !== 'tool_use') continue;
        const i = b.input || {};
        if (b.name === 'TodoWrite' && Array.isArray(i.todos)) plano = i.todos;
        if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(b.name) && i.file_path) arquivos.set(i.file_path, b.name === 'Write' ? 'criado/reescrito' : 'editado');
        if ((b.name === 'Bash' || b.name === 'PowerShell') && i.command) {
          comandos.push(i.description || corta(i.command, 120));
          if (i.run_in_background && !terminadas.has(b.id)) segundoPlano.push(`comando: ${i.description || corta(i.command, 100)}`);
        }
        if (b.name === 'Agent' || b.name === 'Task') {
          const d = `${String(i.subagent_type || 'agente').replace(/^dev-area:/, '')}: ${corta(i.description || i.prompt, 100)}`;
          if (i.run_in_background) { if (!terminadas.has(b.id)) segundoPlano.push(`agente ${d}`); } else agentes.set(b.id, d);
        }
      }
    }
  }

  let git = '';
  try {
    const raiz = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const status = execFileSync('git', ['status', '--short'], { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n').filter(Boolean);
    git = `Branch \`${branch}\` em \`${raiz}\`; ${status.length ? `${status.length} arquivo(s) com mudança não commitada:\n${status.slice(0, 25).map((l) => `  ${l}`).join('\n')}` : 'sem mudanças pendentes.'}`;
  } catch { /* não é repo */ }

  const ultimos = pedidos.slice(-4);
  const partes = [`# Ponto de retomada (salvo antes de compactar, ${trigger === 'auto' ? 'automático' : 'manual'}, ${new Date().toLocaleString('pt-BR')})`];
  partes.push(`Pasta: \`${cwd}\` · sessão ${sessao}`);
  if (ultimos.length) {
    partes.push('## O que o usuário pediu (mais recente por último)');
    partes.push(ultimos.map((p, i) => `${i + 1}. ${corta(p.texto, i === ultimos.length - 1 ? 1500 : 400)}`).join('\n'));
  }
  if (plano?.length) {
    partes.push('## Plano / checklist');
    partes.push(plano.map((t) => `- [${t.status === 'completed' ? 'x' : t.status === 'in_progress' ? '>' : ' '}] ${t.content || t.activeForm}`).join('\n'));
  }
  // arquivos de rascunho (pasta temporária do sistema) não ajudam a retomar
  const tmp = path.resolve(os.tmpdir()).toLowerCase();
  const relevantes = [...arquivos].filter(([f]) => !path.resolve(f).toLowerCase().startsWith(tmp));
  if (relevantes.length) {
    partes.push(`## Arquivos que você mexeu${relevantes.length > 20 ? ' (20 mais recentes)' : ''}`);
    partes.push(relevantes.slice(-20).map(([f, como]) => `- ${f} (${como})`).join('\n'));
  }
  if (comandos.length) { partes.push('## Últimos comandos'); partes.push(comandos.slice(-8).map((c) => `- ${c}`).join('\n')); }
  const pendentes = [...segundoPlano, ...[...agentes.values()].map((d) => `agente ${d} (sem resultado registrado)`)];
  if (pendentes.length) {
    partes.push('## Rodando em segundo plano (pode ainda não ter terminado)');
    partes.push(pendentes.slice(-10).map((d) => `- ${d}`).join('\n'));
  }
  if (git) { partes.push('## Git'); partes.push(git); }
  if (ultimaResposta) { partes.push('## Sua última resposta'); partes.push(corta(ultimaResposta, 1500)); }
  partes.push('## Como continuar\nContinue exatamente de onde parou, sem recomeçar nem repetir o que já está feito. Confira o estado real (arquivos, git) antes de editar de novo. Se algo estava rodando em segundo plano, espere a notificação dele em vez de lançar de novo.');
  return partes.join('\n\n');
}

// uso como hook: `node retomada.mjs salvar` (stdin = JSON do PreCompact)
if (process.argv[2] === 'salvar') {
  try {
    const e = lerEntrada();
    const sessao = String(e.session_id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (sessao && e.transcript_path) {
      const texto = montar({ transcript: e.transcript_path, cwd: e.cwd || process.cwd(), sessao, trigger: e.trigger });
      const dir = path.join(AREA, 'retomada');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${sessao}.md`), texto);
    }
  } catch { /* nunca trava o Claude */ }
  process.exit(0);
}
