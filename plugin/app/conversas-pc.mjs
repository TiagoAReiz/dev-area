// Lê os históricos do Claude Code no PC (~/.claude/projects/<pasta>/<sid>.jsonl): lista, acha e resume.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ATIVA_MS = 2 * 60 * 1000;

export function pastaProjetos() {
  return process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, 'projects')
    : path.join(os.homedir(), '.claude', 'projects');
}

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function entradas(arquivo) {
  let bruto;
  try { bruto = fs.readFileSync(arquivo, 'utf8'); } catch { return []; }
  const out = [];
  for (const linha of bruto.split('\n')) {
    if (!linha.trim()) continue;
    try { out.push(JSON.parse(linha)); } catch { /* linha inválida */ }
  }
  return out;
}

// Texto de uma entrada de usuário que vale como pedido; '' se não vale.
function textoDeUsuario(e) {
  if (e.type !== 'user' || e.isMeta || e.isSidechain) return '';
  const c = e.message?.content;
  let t = '';
  if (typeof c === 'string') t = c;
  else if (Array.isArray(c)) t = c.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('\n');
  t = t.trim();
  return t.startsWith('<') ? '' : t;
}

function textoDeResposta(e) {
  if (e.type !== 'assistant' || e.isSidechain) return '';
  const c = e.message?.content;
  if (typeof c === 'string') return c.trim();
  if (!Array.isArray(c)) return '';
  return c.filter((b) => b && b.type === 'text').map((b) => b.text || '').join('\n').trim();
}

function resumir(arquivo, st) {
  let aiTitle = '';
  let primeiro = '';
  let ultimo = '';
  let lastPrompt = '';
  let pasta = '';
  for (const e of entradas(arquivo)) {
    if (!pasta && e.cwd) pasta = e.cwd;
    if (e.type === 'ai-title' && e.aiTitle) aiTitle = e.aiTitle;
    else if (e.type === 'last-prompt' && e.lastPrompt) lastPrompt = e.lastPrompt;
    else {
      const t = textoDeUsuario(e);
      if (t) { if (!primeiro) primeiro = t; ultimo = t; }
    }
  }
  const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
  return {
    sid: path.basename(arquivo, '.jsonl'),
    arquivo,
    titulo: aiTitle || flat(primeiro).slice(0, 80),
    pasta,
    ultimoPedido: flat(lastPrompt || ultimo).slice(0, 200),
    atualizada: st.mtimeMs,
    ativa: Date.now() - st.mtimeMs < ATIVA_MS,
  };
}

function arquivosDe(dir) {
  const out = [];
  let pastas;
  try { pastas = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const p of pastas) {
    if (!p.isDirectory()) continue;
    const base = path.join(dir, p.name);
    let nomes;
    try { nomes = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
    for (const n of nomes) {
      if (!n.isFile() || !n.name.endsWith('.jsonl')) continue;
      const arquivo = path.join(base, n.name);
      try { out.push({ arquivo, st: fs.statSync(arquivo) }); } catch { /* sumiu */ }
    }
  }
  return out.sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
}

export function listarConversasPc({ dir = pastaProjetos(), limite = 30, busca = '' } = {}) {
  const q = semAcento(busca).trim();
  return arquivosDe(dir)
    .slice(0, limite * 3)
    .map(({ arquivo, st }) => resumir(arquivo, st))
    .filter((c) => !q || [c.titulo, c.pasta, c.ultimoPedido].some((v) => semAcento(v).includes(q)))
    .slice(0, limite);
}

export function acharConversaPc(sid, { dir = pastaProjetos() } = {}) {
  if (!sid) return null;
  const f = arquivosDe(dir).find(({ arquivo }) => path.basename(arquivo, '.jsonl') === sid);
  if (!f) return null;
  const { sid: s, arquivo, titulo, pasta, atualizada, ativa } = resumir(f.arquivo, f.st);
  return { sid: s, arquivo, titulo, pasta, atualizada, ativa };
}

export function lerConversaPc(sid, { dir = pastaProjetos(), max = 6000 } = {}) {
  const c = acharConversaPc(sid, { dir });
  if (!c) return '';
  const linhas = [];
  for (const e of entradas(c.arquivo)) {
    const u = textoDeUsuario(e);
    if (u) { linhas.push(`Usuário: ${u}`); continue; }
    const r = textoDeResposta(e);
    if (r) linhas.push(`Resposta: ${r}`);
  }
  const t = linhas.join('\n');
  return t.length > max ? `(…início omitido…)\n${t.slice(-max)}` : t;
}
