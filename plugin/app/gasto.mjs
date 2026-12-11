// Gasto de tokens: funções puras (peso por modelo, custo relativo, agregação por dia/hora, ranking).
// O custo é RELATIVO (unidades comparáveis entre conversas), não dinheiro: a tabela fica em pesos-modelo.json
// e pode ser sobrescrita em ~/.dev-area/app/pesos.json. A persistência fica no RegistroUso (limites.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
export const CAMPOS = ['entrada', 'saida', 'cacheLido', 'cacheEscrito'];

export const PESOS_PADRAO = {
  unidade: 1000,
  modelos: { haiku: 0.33, sonnet: 1, opus: 1.67 },
  tokens: { entrada: 1, saida: 5, cacheLido: 0.1, cacheEscrito: 1.25 },
};

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const pos = (v, padrao) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : padrao);

// mescla (arquivo do plugin <- arquivo do usuário) sobre o padrão; valor inválido cai no padrão
export function mesclarPesos(...fontes) {
  const r = { unidade: PESOS_PADRAO.unidade, modelos: { ...PESOS_PADRAO.modelos }, tokens: { ...PESOS_PADRAO.tokens } };
  for (const f of fontes) {
    if (!f || typeof f !== 'object') continue;
    r.unidade = pos(f.unidade, r.unidade);
    for (const k of Object.keys(f.modelos || {})) r.modelos[k] = pos(f.modelos[k], r.modelos[k] ?? 1);
    for (const k of CAMPOS) if (f.tokens && k in f.tokens) r.tokens[k] = pos(f.tokens[k], r.tokens[k]);
  }
  return r;
}

export function carregarPesos({ usuario } = {}) {
  const ler = (a) => { try { return JSON.parse(fs.readFileSync(a, 'utf8')); } catch { return null; } };
  return mesclarPesos(ler(path.join(AQUI, 'pesos-modelo.json')), usuario ? ler(usuario) : null);
}

// 'claude-opus-4-5-20251101' -> 'opus'; desconhecido -> 'sonnet' (o padrão do plugin)
export function familiaDoModelo(id) {
  const s = String(id || '').toLowerCase();
  if (s.includes('haiku')) return 'haiku';
  if (s.includes('opus')) return 'opus';
  return 'sonnet';
}

export const usoVazio = () => ({ entrada: 0, saida: 0, cacheLido: 0, cacheEscrito: 0, turnos: 0, rel: 0 });

export function custoRelativo(uso, modelo, pesos = PESOS_PADRAO) {
  const t = pesos.tokens || PESOS_PADRAO.tokens;
  const soma = CAMPOS.reduce((s, k) => s + num(uso?.[k]) * (t[k] ?? 0), 0);
  const m = pesos.modelos?.[familiaDoModelo(modelo)] ?? 1;
  return (soma / (pesos.unidade || 1000)) * m;
}

// `result` do SDK -> [{ modelo, entrada, saida, cacheLido, cacheEscrito }]. Medido (SDK 0.3.333, haiku, 2 turnos): `usage`
// é do turno, mas `modelUsage` (e total_cost_usd) é o ACUMULADO da sessão: passe o retorno por deltaDoAcumulado().
// Sem modelUsage cai no `usage` do turno (já é delta: `acumulado` fica falso).
export function usoDoResultado(msg) {
  const mu = msg?.modelUsage;
  const linhas = [];
  if (mu && typeof mu === 'object') {
    for (const [modelo, u] of Object.entries(mu)) {
      linhas.push({ modelo, entrada: num(u.inputTokens), saida: num(u.outputTokens), cacheLido: num(u.cacheReadInputTokens), cacheEscrito: num(u.cacheCreationInputTokens) });
    }
  }
  if (linhas.length) linhas.acumulado = true;
  else if (msg?.usage) {
    const u = msg.usage;
    linhas.push({ modelo: msg.model || '', entrada: num(u.input_tokens), saida: num(u.output_tokens), cacheLido: num(u.cache_read_input_tokens), cacheEscrito: num(u.cache_creation_input_tokens) });
  }
  const r = linhas.filter((l) => CAMPOS.some((k) => l[k] > 0));
  r.acumulado = !!linhas.acumulado;
  return r;
}

// O `result` pode trazer o acumulado da sessão em vez do turno: converte em delta contra o acumulado anterior
// (por modelo). `anterior` é { [modelo]: {campos} } e é atualizado no lugar.
export function deltaDoAcumulado(anterior, linhas) {
  if (linhas.acumulado === false) return linhas;
  return linhas.map((l) => {
    const a = anterior[l.modelo] || {};
    const cresceu = CAMPOS.every((k) => l[k] >= (a[k] || 0));
    const d = { modelo: l.modelo };
    for (const k of CAMPOS) d[k] = cresceu ? l[k] - (a[k] || 0) : l[k];
    anterior[l.modelo] = { entrada: l.entrada, saida: l.saida, cacheLido: l.cacheLido, cacheEscrito: l.cacheEscrito };
    return d;
  }).filter((l) => CAMPOS.some((k) => l[k] > 0));
}

export const diaLocal = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const horaLocal = (t = Date.now()) => { const d = new Date(t); return `${diaLocal(t)}T${String(d.getHours()).padStart(2, '0')}`; };
const inicioDaHora = (chave) => { const [d, h] = chave.split('T'); const [a, m, di] = d.split('-').map(Number); return new Date(a, m - 1, di, Number(h)).getTime(); };

// Soma `linhas` (uma por modelo) no acumulado `dados` ({ dias, horas }) sob a conversa `quem`. Muda `dados` no lugar.
export function acumularGasto(dados, quem, linhas, { t = Date.now(), pesos = PESOS_PADRAO, manterDias = 14, manterHoras = 24 * 8 } = {}) {
  dados.dias ||= {}; dados.horas ||= {};
  const dia = (dados.dias[diaLocal(t)] ||= {});
  const c = (dia[quem.id] ||= { ...usoVazio(), titulo: quem.titulo || '', pai: quem.pai || null, principal: !!quem.principal, modelo: '' });
  if (quem.titulo) c.titulo = quem.titulo;
  const h = (dados.horas[horaLocal(t)] ||= usoVazio());
  for (const l of linhas) {
    const rel = custoRelativo(l, l.modelo, pesos);
    for (const k of CAMPOS) { c[k] += num(l[k]); h[k] += num(l[k]); }
    c.rel += rel; h.rel += rel;
    c.modelo = familiaDoModelo(l.modelo);
  }
  if (linhas.length) { c.turnos++; h.turnos++; }
  for (const k of Object.keys(dados.dias).sort().slice(0, -manterDias)) delete dados.dias[k];
  for (const k of Object.keys(dados.horas).sort().slice(0, -manterHoras)) delete dados.horas[k];
  return c;
}

const somaCampos = (a, b) => { for (const k of [...CAMPOS, 'turnos', 'rel']) a[k] += num(b[k]); return a; };

// total de um dia + ranking das conversas (mais gastou primeiro; o gasto dos agentes entra também na linha do pai em `familia`)
export function resumoDoDia(dados, dia = diaLocal(), { limite = 10 } = {}) {
  const conv = dados?.dias?.[dia] || {};
  const total = usoVazio();
  const itens = Object.entries(conv).map(([id, c]) => { somaCampos(total, c); return { id, ...c }; });
  itens.sort((a, b) => b.rel - a.rel);
  return { dia, total, ranking: itens.slice(0, limite), conversas: itens.length };
}

// gasto desde `desde` (ms), em buckets de hora: a janela de 5 h e a semana
export function totalDesde(dados, desde, { ate = Date.now() } = {}) {
  const total = usoVazio();
  for (const [chave, h] of Object.entries(dados?.horas || {})) {
    const ini = inicioDaHora(chave);
    if (ini + 3600_000 > desde && ini <= ate) somaCampos(total, h);
  }
  return total;
}

// quanto o contexto fixo (system prompt, ferramentas, skills, MCP) pesa, a partir das categorias do getContextUsage
export function contextoFixo(contexto) {
  const cats = (contexto?.categorias || []).filter((c) => /system|tool|mcp|skill|agent|memory|claude\.?md/i.test(`${c.id} ${c.nome}`));
  const tokens = cats.reduce((s, c) => s + num(c.tokens), 0);
  return { tokens, categorias: cats.map((c) => ({ nome: c.nome || c.id, tokens: c.tokens })) };
}
