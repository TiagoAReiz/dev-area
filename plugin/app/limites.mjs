// Painel de limites: junta, num formato só, o uso/limite de cada IA conectada.
// - Claude: o uso da assinatura que a tela já busca (sessoes.uso()).
// - Codex (conta ChatGPT): `codex app-server` -> account/rateLimits/read (não gasta cota); sem ele, o último
//   snapshot `rate_limits` gravado nos logs de sessão (~/.codex/sessions/**/rollout-*.jsonl).
// - Gemini (chave do AI Studio): o Google não expõe a cota restante da chave; a tela conta as execuções/tokens
//   do dia (do `result.stats` do `gemini -o stream-json`) e guarda o último 429/503.
// Nunca lê credenciais (auth.json, oauth_creds.json): só logs e a resposta do próprio CLI.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { acumularGasto, resumoDoDia, totalDesde } from './gasto.mjs';

const WIN = process.platform === 'win32';
export const DOC_GEMINI = 'https://aistudio.google.com/rate-limit';

// ---------------------------------------------------------------- registro local (Codex/Gemini)
// { dias: { 'AAAA-MM-DD': { codex: { execucoes, erros, entrada, saida, modelos: { m: n } } } }, ultimoErro: { codex: {...} } }
const diaLocal = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export function tokensDe(ia, uso) {
  if (!uso || typeof uso !== 'object') return { entrada: 0, saida: 0 };
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  // Codex (turn.completed.usage): input_tokens inclui o cache; Gemini (result.stats): input_tokens / output_tokens
  return { entrada: n(uso.input_tokens ?? uso.prompt_tokens), saida: n(uso.output_tokens ?? uso.candidates_tokens) + n(ia === 'codex' ? uso.reasoning_output_tokens : 0) };
}

// erro de limite/sobrecarga num texto de erro de CLI -> { codigo, tipo, texto, limite?, metrica?, tentarEm? } ou null
export function classificarErro(ia, texto) {
  const t = String(texto || '');
  if (!t) return null;
  const limite = /hit your usage limit|usage_limit_reached|out of credits|rate.?limit|resource_exhausted|quota|\b429\b|too many requests/i.test(t);
  const sobrecarga = /\b503\b|overloaded|unavailable/i.test(t);
  if (!limite && !sobrecarga) return null;
  const r = { codigo: limite ? 429 : 503, tipo: limite ? 'limite' : 'sobrecarga', texto: t.replace(/\s+/g, ' ').slice(0, 300) };
  if (ia === 'gemini') {
    const m = t.match(/quota metric[^:]*:\s*([\w./-]+)|metric:\s*([\w./-]+)/i); if (m) r.metrica = m[1] || m[2];
    const l = t.match(/\blimit:\s*(\d+)/i); if (l) r.limite = Number(l[1]);
    const s = t.match(/retry in\s*([\d.]+)\s*s/i) || t.match(/"retryDelay":\s*"(\d+)s"/i); if (s) r.tentarEm = Math.round(Number(s[1]));
  }
  return r;
}

export class RegistroUso {
  constructor({ arquivo }) {
    this.arquivo = arquivo;
    this.ler();
  }

  // relê antes de gravar: o script agente.mjs (outro processo) também anota no mesmo arquivo
  ler() {
    try { this.d = JSON.parse(fs.readFileSync(this.arquivo, 'utf8')); } catch { this.d = {}; }
    if (!this.d || typeof this.d !== 'object') this.d = {};
    this.d.dias ||= {}; this.d.ultimoErro ||= {};
  }

  // uma execução de CLI terminou: { ok, uso, erro, modelo }
  anotar(ia, { ok, uso, erro, modelo, t = Date.now() } = {}) {
    this.ler();
    const dia = (this.d.dias[diaLocal(t)] ||= {});
    const r = (dia[ia] ||= { execucoes: 0, erros: 0, entrada: 0, saida: 0, modelos: {} });
    const tk = tokensDe(ia, uso);
    r.execucoes++; r.entrada += tk.entrada; r.saida += tk.saida;
    if (!ok) r.erros++;
    if (modelo) r.modelos[modelo] = (r.modelos[modelo] || 0) + 1;
    const c = !ok && classificarErro(ia, erro);
    if (c) this.d.ultimoErro[ia] = { ...c, modelo: modelo || null, quando: t };
    // guarda 14 dias
    for (const k of Object.keys(this.d.dias).sort().slice(0, -14)) delete this.d.dias[k];
    this.salvar();
    return c || null;
  }

  hoje(ia, t = Date.now()) {
    this.ler();
    const r = this.d.dias[diaLocal(t)]?.[ia];
    return { execucoes: r?.execucoes || 0, erros: r?.erros || 0, tokens: { entrada: r?.entrada || 0, saida: r?.saida || 0 }, modelos: r?.modelos || {} };
  }

  ultimoErro(ia) { this.ler(); return this.d.ultimoErro[ia] || null; }

  // Gasto de tokens do Claude da tela (por conversa, por dia e por hora): vive no mesmo arquivo, em `gasto`
  anotarGasto(quem, linhas, opcoes = {}) {
    this.ler();
    const c = acumularGasto((this.d.gasto ||= {}), quem, linhas, opcoes);
    this.salvar();
    return c;
  }
  gasto() { this.ler(); return this.d.gasto || {}; }
  resumoGasto(dia, opcoes) { return resumoDoDia(this.gasto(), dia, opcoes); }
  gastoDesde(desde, opcoes) { return totalDesde(this.gasto(), desde, opcoes); }

  salvar() {
    try { fs.mkdirSync(path.dirname(this.arquivo), { recursive: true }); fs.writeFileSync(this.arquivo, JSON.stringify(this.d)); } catch { /* sem disco: só não persiste */ }
  }
}

// ---------------------------------------------------------------- Codex
export const pastaCodex = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

// rótulo da janela pelo tamanho (o plano free tem só uma de 30 dias; Plus/Pro têm 5 h + semana)
export function rotuloJanela(min) {
  const m = Number(min);
  if (!m) return 'Janela';
  if (m === 300) return 'Sessão (5 h)';
  if (m === 10080) return 'Semana';
  if (m >= 40000 && m <= 45000) return 'Mês (30 dias)';
  if (m % 1440 === 0) return `${m / 1440} dias`;
  if (m % 60 === 0) return `${m / 60} h`;
  return `${m} min`;
}

// snapshot de rate_limits (snake_case dos logs ou camelCase do app-server) -> { plano, janelas, creditos, bloqueado }
export function normalizarCodex(rl, { quando = Date.now(), agora = Date.now() } = {}) {
  if (!rl || typeof rl !== 'object') return null;
  const janelas = [];
  for (const k of ['primary', 'secondary']) {
    const w = rl[k];
    if (!w) continue;
    const min = w.window_minutes ?? w.windowDurationMins;
    let reseta = w.resets_at ?? w.resetsAt;
    if (reseta == null && (w.resets_in_seconds ?? w.resetsInSeconds) != null) reseta = quando / 1000 + Number(w.resets_in_seconds ?? w.resetsInSeconds);
    const resetaMs = reseta != null ? Number(reseta) * (Number(reseta) < 1e12 ? 1000 : 1) : null;
    const pct = Number(w.used_percent ?? w.usedPercent);
    const j = { rotulo: rotuloJanela(min), pct: Number.isFinite(pct) ? pct : null, reseta: resetaMs };
    if (resetaMs && resetaMs < agora) { j.pct = null; j.nota = 'a janela já reiniciou desde a última leitura'; }
    janelas.push(j);
  }
  const cr = rl.credits;
  return {
    plano: rl.plan_type ?? rl.planType ?? null,
    janelas,
    creditos: cr ? { tem: !!(cr.has_credits ?? cr.hasCredits), ilimitado: !!cr.unlimited, saldo: cr.balance ?? null } : null,
    bloqueado: rl.rate_limit_reached_type ?? rl.rateLimitReachedType ?? null,
  };
}

// última linha `token_count` com rate_limits num pedaço de JSONL de sessão -> { rl, quando } ou null
export function rateLimitsDoLog(texto) {
  const linhas = String(texto || '').split('\n');
  for (let i = linhas.length - 1; i >= 0; i--) {
    const l = linhas[i];
    if (!l.includes('"rate_limits"')) continue;
    let ev; try { ev = JSON.parse(l); } catch { continue; }
    const rl = ev?.payload?.rate_limits ?? ev?.rate_limits ?? ev?.msg?.rate_limits;
    if (rl && (rl.primary || rl.secondary)) return { rl, quando: Date.parse(ev.timestamp) || null };
  }
  return null;
}

// arquivos de sessão mais novos primeiro (sessions/AAAA/MM/DD/rollout-*.jsonl), até `max`
function sessoesRecentes(base, max = 12) {
  const out = [];
  const desc = (d) => { try { return fs.readdirSync(d).sort().reverse(); } catch { return []; } };
  for (const a of desc(base)) for (const m of desc(path.join(base, a))) for (const d of desc(path.join(base, a, m))) {
    for (const f of desc(path.join(base, a, m, d)).filter((x) => x.endsWith('.jsonl'))) {
      out.push(path.join(base, a, m, d, f));
      if (out.length >= max) return out;
    }
  }
  return out;
}

// lê só o fim de cada arquivo (podem ter MBs)
export function ultimoSnapshotCodex(pasta = pastaCodex()) {
  let melhor = null;
  for (const f of sessoesRecentes(path.join(pasta, 'sessions'))) {
    try {
      const tam = fs.statSync(f).size;
      const n = Math.min(tam, 512 * 1024);
      const buf = Buffer.alloc(n);
      const fd = fs.openSync(f, 'r');
      try { fs.readSync(fd, buf, 0, n, tam - n); } finally { fs.closeSync(fd); }
      const r = rateLimitsDoLog(buf.toString('utf8'));
      if (r && (!melhor || (r.quando || 0) > (melhor.quando || 0))) melhor = r;
      if (melhor) break; // o arquivo mais novo com snapshot basta
    } catch { /* arquivo sumiu */ }
  }
  return melhor;
}

// Pergunta ao `codex app-server` (JSON-RPC por stdio) os limites da conta. Não roda modelo, não gasta cota.
export function limitesCodexAoVivo({ comando, timeout = 15000 } = {}) {
  return new Promise((ok) => {
    let p;
    try {
      const { cmd, pre } = comando('codex');
      p = spawn(cmd, [...pre, 'app-server'], { windowsHide: true, env: { ...process.env, NO_COLOR: '1' } });
    } catch { ok(null); return; }
    let buf = ''; let fim = false;
    const terminar = (r) => {
      if (fim) return; fim = true; clearTimeout(t);
      try { p.stdin.end(); } catch { /* */ } // sem stdin o app-server sai sozinho
      setTimeout(() => { if (p.exitCode == null) { try { if (WIN) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); else p.kill(); } catch { /* */ } } }, 3000).unref();
      ok(r);
    };
    const t = setTimeout(() => terminar(null), timeout);
    const enviar = (o) => { try { p.stdin.write(`${JSON.stringify(o)}\n`); } catch { /* */ } };
    p.on('error', () => terminar(null));
    p.on('close', () => terminar(null));
    p.stdin.on('error', () => {});
    p.stderr.on('data', () => {});
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(l); } catch { continue; }
        if (m.id === 1) { enviar({ jsonrpc: '2.0', method: 'initialized' }); enviar({ jsonrpc: '2.0', id: 2, method: 'account/rateLimits/read' }); }
        if (m.id === 2) terminar(m.result?.rateLimits ? { rl: m.result.rateLimits, permitido: m.result.ordinaryUsageAllowed !== false } : null);
      }
    });
    enviar({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'dev-area', version: '1' } } });
  });
}

// ---------------------------------------------------------------- Gemini
// próxima meia-noite no horário do Pacífico (quando a cota diária RPD do AI Studio zera)
export function proximaMeiaNoitePacifico(agora = Date.now()) {
  const partes = (t) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(t)).map((p) => [p.type, Number(p.value)]));
  const p = partes(agora);
  const passados = ((p.hour * 60 + p.minute) * 60 + p.second) * 1000 + (agora % 1000);
  let alvo = agora - passados + 24 * 3600_000;
  // horário de verão: ajusta se o "dia" teve 23 ou 25 h
  const q = partes(alvo);
  if (q.hour !== 0) alvo -= (q.hour > 12 ? q.hour - 24 : q.hour) * 3600_000;
  return alvo;
}

// ---------------------------------------------------------------- montagem
export function paraMs(t) {
  if (t == null || t === '') return null;
  const n = Number(t);
  if (!Number.isNaN(n)) return n < 1e12 ? n * 1000 : n;
  const d = Date.parse(t); return Number.isNaN(d) ? null : d;
}
const nivelPct = (pct) => (pct == null ? 'normal' : pct >= 90 ? 'critico' : pct >= 70 ? 'aviso' : 'normal');

export function itemClaude(uso, conta, agora = Date.now()) {
  const janelas = (uso?.janelas || []).map((j) => ({ rotulo: j.rotulo, pct: j.pct ?? null, reseta: paraMs(j.reseta), severidade: j.severidade || null }));
  return {
    id: 'claude', nome: 'Claude', conectado: conta?.logado !== false, plano: uso?.plano || null,
    fonte: uso ? 'API de uso da assinatura (Agent SDK, experimental)' : 'sem leitura da assinatura agora',
    janelas, hoje: null, ultimoErro: null,
    extra: uso?.extra || null, divisao: uso?.divisao || [], disponivel: !!uso?.disponivel,
    atualizado: uso?.atualizado || agora,
  };
}

export function itemCodex({ conta, vivo, log, registro, agora = Date.now() }) {
  const fonteRl = vivo?.rl ? { rl: vivo.rl, quando: agora, fonte: 'conta ChatGPT (codex app-server, ao vivo)' }
    : log?.rl ? { rl: log.rl, quando: log.quando || agora, fonte: 'último registro nas sessões do Codex (~/.codex/sessions)' } : null;
  const n = fonteRl ? normalizarCodex(fonteRl.rl, { quando: fonteRl.quando, agora }) : null;
  const erro = registro?.ultimoErro('codex') || null;
  return {
    id: 'codex', nome: 'Codex', conectado: !!conta?.logado, plano: n?.plano || null, como: conta?.como || null,
    fonte: fonteRl?.fonte || 'sem dados ainda', janelas: n?.janelas || [],
    creditos: n?.creditos || null, bloqueado: n?.bloqueado || (vivo && vivo.permitido === false ? 'limite' : null),
    hoje: registro ? registro.hoje('codex', agora) : null, ultimoErro: erro,
    atualizado: fonteRl?.quando || null,
  };
}

export function itemGemini({ conta, registro, modelo, limiteDia, agora = Date.now() }) {
  const hoje = registro ? registro.hoje('gemini', agora) : { execucoes: 0, tokens: { entrada: 0, saida: 0 } };
  const erro = registro?.ultimoErro('gemini') || null;
  const reseta = proximaMeiaNoitePacifico(agora);
  const lim = Number(limiteDia) > 0 ? Number(limiteDia) : null;
  // o 429 de hoje (antes do reset) vale como "limite atingido"
  const erroHoje = erro && erro.tipo === 'limite' && erro.quando > reseta - 24 * 3600_000 ? erro : null;
  const janela = { rotulo: 'Hoje (execuções pela tela)', usado: hoje.execucoes, limite: lim, pct: lim ? Math.min(100, (hoje.execucoes / lim) * 100) : null, reseta };
  if (erroHoje && janela.pct == null) janela.nota = 'o Google recusou por cota hoje';
  return {
    id: 'gemini', nome: 'Gemini', conectado: !!conta?.logado, como: conta?.como || null, modelo: modelo || null,
    fonte: 'contagem local da tela (o Google não informa a cota restante da chave)', link: DOC_GEMINI,
    janelas: [janela], hoje, ultimoErro: erro, bloqueado: erroHoje ? 'limite' : null,
    atualizado: agora,
  };
}

export { nivelPct, diaLocal };
