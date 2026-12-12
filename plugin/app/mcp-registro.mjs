// Registro de MCPs do dev-area: ~/.dev-area/mcp.json (servidores) + ~/.dev-area/.env (segredos).
// O JSON guarda só REFERÊNCIAS ${VAR}; os valores ficam no .env (modo 0600) e são resolvidos na hora de montar a sessão.
// Segredo nunca volta pela API, nunca vai para log, mensagem de erro ou resultado de teste (tudo passa por mascarar()).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { destinoDaSessao, entradaNoEscopo } from './contexto-agentes.mjs';

export class ErroMcp extends Error {}

export const TIPOS = ['stdio', 'http', 'sse'];
export const RESERVADOS = ['dev-area-tela', 'claude-in-chrome', 'ide', 'catalogo'];
const NOME_OK = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const VAR_OK = /^[A-Z_][A-Z0-9_]{0,63}$/;
const REF = /\$\{([A-Z_][A-Z0-9_]*)\}/g;
const CHAVE_SECRETA = /(key|token|secret|pass(word|wd)?|auth|cred|bearer|cookie|signature|private)/i;
// formatos conhecidos de segredo: se aparecerem literais em qualquer campo, a entrada é recusada
const PADRAO_SEGREDO = /\b(sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|gho_[A-Za-z0-9]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}|glpat-[A-Za-z0-9_-]{15,})/;
const ELEVACAO = /^(sudo|su|doas|runas|pkexec|gsudo)$/i;
const ENVOLTORIOS_SHELL = /^(sh|bash|zsh|cmd|cmd\.exe|powershell|powershell\.exe|pwsh|pwsh\.exe)$/i;
const PORTA_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/;

export const AREA_PADRAO = () => process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
const refs = (s) => [...String(s ?? '').matchAll(REF)].map((m) => m[1]);
const semRefs = (s) => String(s ?? '').replace(REF, '');
const ehObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

// ---- .env ---------------------------------------------------------------
export function lerEnv(arq) {
  const r = {};
  let t = '';
  try { t = fs.readFileSync(arq, 'utf8'); } catch { return r; }
  for (const linha of t.split(/\r?\n/)) {
    const m = linha.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || linha.trim().startsWith('#')) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"') && v.length > 1) || (v.startsWith("'") && v.endsWith("'") && v.length > 1)) v = v.slice(1, -1);
    r[m[1]] = v;
  }
  return r;
}

function gravarEnv(arq, nome, valor) {
  let linhas = [];
  try { linhas = fs.readFileSync(arq, 'utf8').split(/\r?\n/); } catch { /* novo */ }
  const re = new RegExp(`^\\s*(?:export\\s+)?${nome}\\s*=`);
  const nova = valor == null ? null : `${nome}=${JSON.stringify(valor)}`;
  let achou = false;
  const saida = [];
  for (const l of linhas) {
    if (re.test(l)) { achou = true; if (nova) saida.push(nova); continue; }
    saida.push(l);
  }
  if (!achou && nova) {
    while (saida.length && saida[saida.length - 1] === '') saida.pop();
    saida.push(nova);
  }
  while (saida.length && saida[saida.length - 1] === '') saida.pop();
  fs.mkdirSync(path.dirname(arq), { recursive: true });
  fs.writeFileSync(arq, `${saida.join('\n')}\n`, { mode: 0o600 });
  try { fs.chmodSync(arq, 0o600); } catch { /* Windows */ }
}

// ---- mascaramento -------------------------------------------------------
// substitui qualquer valor secreto conhecido (e padrões de token) por ***
export function mascarar(texto, segredos = []) {
  let t = String(texto ?? '');
  for (const s of [...segredos].filter((x) => typeof x === 'string' && x.length >= 4).sort((a, b) => b.length - a.length)) t = t.split(s).join('***');
  return t.replace(new RegExp(PADRAO_SEGREDO.source, 'g'), '***');
}

// ---- validação ----------------------------------------------------------
function valorSeguro(rotulo, v, { chave } = {}) {
  const s = String(v ?? '');
  if (PADRAO_SEGREDO.test(s)) throw new ErroMcp(`${rotulo}: parece um segredo escrito direto. Use uma referência \${NOME} e guarde o valor no painel (vai para ~/.dev-area/.env).`);
  if (chave && CHAVE_SECRETA.test(chave) && s.trim() !== '' && !refs(s).length) {
    throw new ErroMcp(`${rotulo}: "${chave}" parece segredo e está literal. Use uma referência \${NOME} e guarde o valor no painel.`);
  }
}

function normalizarEscopo(e) {
  const base = { taylor: false, agentes: false, jorel: false };
  if (e == null) return base;
  if (!ehObj(e)) throw new ErroMcp('escopo inválido: use { taylor, agentes, jorel }');
  for (const k of Object.keys(e)) if (!(k in base)) throw new ErroMcp(`escopo inválido: "${k}" (use taylor, agentes ou jorel)`);
  for (const k of Object.keys(base)) {
    const v = e[k];
    if (v == null) continue;
    if (typeof v === 'boolean') base[k] = v;
    else if (k === 'agentes' && Array.isArray(v)) {
      const l = v.map((x) => String(x).trim().toLowerCase());
      if (!l.length || l.some((x) => !/^[a-z0-9_-]{1,30}$/.test(x))) throw new ErroMcp('escopo.agentes: lista de tipos de agente inválida (ex.: ["qa","codigo","banco"])');
      base[k] = [...new Set(l)];
    } else throw new ErroMcp(`escopo.${k} inválido: use true/false${k === 'agentes' ? ' ou uma lista de tipos de agente' : ''}`);
  }
  return base;
}

// Valida e normaliza uma entrada. -> { entrada, avisos[] }. Lança ErroMcp.
export function validarEntrada(nome, bruta) {
  if (!NOME_OK.test(String(nome || ''))) throw new ErroMcp('nome inválido: use letras minúsculas, números, - e _ (até 40 caracteres)');
  if (RESERVADOS.includes(nome)) throw new ErroMcp(`o nome "${nome}" é reservado`);
  if (!ehObj(bruta)) throw new ErroMcp('entrada inválida');
  const tipo = bruta.tipo || 'stdio';
  if (!TIPOS.includes(tipo)) throw new ErroMcp(`tipo inválido: ${tipo} (use stdio, http ou sse)`);
  const avisos = [];
  const e = { tipo, descricao: String(bruta.descricao || '').slice(0, 300), origem: String(bruta.origem || 'manual').slice(0, 120), escopo: normalizarEscopo(bruta.escopo), ligado: !!bruta.ligado };
  if (!/^(manual|oficial:[\w .@/-]{1,60}|registro:[\w.@/-]{1,110})$/.test(e.origem)) throw new ErroMcp('origem inválida: use "manual", "oficial:<fornecedor>" ou "registro:<namespace>"');
  if (bruta.fonte) {
    let u;
    try { u = new URL(String(bruta.fonte)); } catch { throw new ErroMcp('fonte: link inválido'); }
    if (!/^https?:$/.test(u.protocol)) throw new ErroMcp('fonte: use um link http(s)');
    e.fonte = u.href;
  }
  if (bruta.permissoes) e.permissoes = String(bruta.permissoes).slice(0, 600);
  if (bruta.pendente) e.pendente = true;
  if (bruta.pendente && e.ligado) throw new ErroMcp('entrada pendente não pode nascer ligada: só o ok explícito do usuário liga');

  const variaveis = new Set();
  const checarMapa = (campo, mapa) => {
    if (mapa == null) return {};
    if (!ehObj(mapa)) throw new ErroMcp(`${campo} inválido: use { CHAVE: "\${VARIAVEL}" }`);
    const r = {};
    for (const [k, v] of Object.entries(mapa)) {
      if (typeof v !== 'string') throw new ErroMcp(`${campo}.${k}: o valor deve ser texto`);
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(k)) throw new ErroMcp(`${campo}: nome de chave inválido "${k}"`);
      valorSeguro(`${campo}.${k}`, v, { chave: k });
      for (const x of refs(v)) variaveis.add(x);
      r[k] = v;
    }
    return r;
  };

  if (tipo === 'stdio') {
    const cmd = String(bruta.comando ?? '').trim();
    if (!cmd) throw new ErroMcp('comando vazio');
    if (/\s/.test(cmd) && !(path.isAbsolute(cmd) && !/[;&|<>`$"'%^()]/.test(cmd))) throw new ErroMcp('comando deve ser só o executável (ex.: npx); os argumentos vão em "args"');
    if (/[;&|<>`$"'%^()\\]/.test(path.basename(cmd)) || /[\r\n\0]/.test(cmd)) throw new ErroMcp('comando com caracteres de shell não é aceito');
    const base = path.basename(cmd).replace(/\.(exe|cmd|bat)$/i, '');
    if (ELEVACAO.test(base)) throw new ErroMcp(`"${base}" pede privilégio elevado: não é aceito`);
    if (ENVOLTORIOS_SHELL.test(path.basename(cmd))) throw new ErroMcp('não use um shell como comando: informe o programa do servidor MCP e os argumentos');
    e.comando = cmd;
    const args = bruta.args == null ? [] : bruta.args;
    if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) throw new ErroMcp('args deve ser uma lista de textos');
    for (const a of args) {
      if (/[\r\n\0]/.test(a)) throw new ErroMcp('args com quebra de linha não é aceito');
      if (ELEVACAO.test(a)) throw new ErroMcp(`argumento "${a}" pede privilégio elevado: não é aceito`);
      if (process.platform === 'win32' && /["%^&|<>]/.test(semRefs(a))) throw new ErroMcp(`argumento "${a}" tem caractere especial do cmd.exe: não é aceito`);
      valorSeguro('args', a);
      const m = a.match(/^--?([\w-]+)=(.+)$/);
      if (m && CHAVE_SECRETA.test(m[1]) && !refs(m[2]).length) throw new ErroMcp(`args: "--${m[1]}=…" parece segredo literal. Use \${NOME} ou passe por env.`);
      for (const x of refs(a)) variaveis.add(x);
    }
    e.args = args;
    e.env = checarMapa('env', bruta.env);
    const pacote = args.find((a) => !a.startsWith('-')) || '';
    if (/^(npx|pnpx|bunx|uvx|pipx|dlx)$/i.test(base) || /^(npm|pnpm|yarn|bun)$/i.test(base)) {
      if (!pacote) avisos.push('não achei o pacote nos args');
      else if (/@latest$/i.test(pacote) || !/(@[\w.^~<>=-]*\d|==\d)/.test(pacote.replace(/^@/, ''))) avisos.push(`versão não fixada em "${pacote}": prefira nome@x.y.z para não executar código novo sem querer`);
    }
  } else {
    if (bruta.comando) throw new ErroMcp(`servidores ${tipo} usam "url", não "comando"`);
    let u;
    try { u = new URL(String(bruta.url || '').replace(REF, 'x')); } catch { throw new ErroMcp('url inválida'); }
    const url = String(bruta.url);
    if (u.username || u.password) throw new ErroMcp('url com usuário/senha embutidos: use headers com ${VARIAVEL}');
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && PORTA_LOCAL.test(u.hostname))) throw new ErroMcp('url deve ser https (http só em localhost)');
    for (const par of (url.split('?')[1] || '').split('&')) {
      const [k, v = ''] = par.split('=');
      if (CHAVE_SECRETA.test(k) && v && !/^\$\{[A-Z_][A-Z0-9_]*\}$/.test(v)) throw new ErroMcp(`url: o parâmetro "${k}" parece segredo literal; use \${NOME}`);
    }
    valorSeguro('url', url);
    for (const x of refs(url)) variaveis.add(x);
    e.url = url;
    e.headers = checarMapa('headers', bruta.headers);
  }
  e.variaveis = [...variaveis].sort();
  return { entrada: e, avisos };
}

// ---- resolução de ${VAR} ------------------------------------------------
// -> { cfg, faltando[], segredos[] } ; cfg no formato do mcpServers do SDK
export function resolverEntrada(e, vars) {
  const faltando = new Set();
  const usados = new Set();
  const sub = (s) => String(s ?? '').replace(REF, (_, n) => {
    const v = vars[n];
    if (v == null || v === '') { faltando.add(n); return ''; }
    usados.add(v);
    return v;
  });
  const mapa = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, sub(v)]));
  const cfg = e.tipo === 'stdio'
    ? { type: 'stdio', command: e.comando, args: (e.args || []).map(sub), ...(e.env && Object.keys(e.env).length ? { env: mapa(e.env) } : {}) }
    : { type: e.tipo, url: sub(e.url), ...(e.headers && Object.keys(e.headers).length ? { headers: mapa(e.headers) } : {}) };
  return { cfg, faltando: [...faltando].sort(), segredos: [...usados] };
}

// ---- teste: cliente JSON-RPC mínimo (stdio e http), sem subir nada além do próprio servidor ----
const PROTOCOLO = '2025-03-26';
// tokens aproximados que as definições das ferramentas somam ao contexto (~3,5 caracteres por token, como o resto do painel)
export const estimarTokens = (ferramentas) => Math.ceil(JSON.stringify((ferramentas || []).map((t) => ({ name: t.name, description: t.description || '', input_schema: t.inputSchema || {} }))).length / 3.5);

const CMD_SHIMS = /^(npx|npm|pnpm|pnpx|yarn|uvx|bunx|bun)$/i;
function lancar(cfg) {
  const env = { ...process.env, ...(cfg.env || {}) };
  const opcoes = { env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true };
  if (process.platform === 'win32' && CMD_SHIMS.test(path.basename(cfg.command).replace(/\.(cmd|exe)$/i, ''))) {
    // npx & cia são .cmd no Windows: rodam pelo cmd.exe, com os args entre aspas (a validação já barrou aspas e metacaracteres)
    const linha = `"${[cfg.command, ...cfg.args.map((a) => `"${a}"`)].join(' ')}"`;
    return spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', linha], { ...opcoes, windowsVerbatimArguments: true });
  }
  return spawn(cfg.command, cfg.args, opcoes);
}

function testarStdio(cfg, limiteMs) {
  return new Promise((resolve, reject) => {
    let filho;
    try { filho = lancar(cfg); } catch (e) { reject(new Error(`não consegui executar "${cfg.command}": ${e.code || e.message}`)); return; }
    let buf = ''; let feito = false; let proximo = 1;
    const pend = new Map();
    const acabar = (fn, v) => { if (feito) return; feito = true; clearTimeout(t); try { filho.kill(); } catch { /* */ } fn(v); };
    const t = setTimeout(() => acabar(reject, new Error(`sem resposta em ${Math.round(limiteMs / 1000)}s`)), limiteMs);
    const chamar = (method, params) => new Promise((res, rej) => { const id = proximo++; pend.set(id, { res, rej }); filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
    filho.on('error', (e) => acabar(reject, new Error(`não consegui executar "${cfg.command}": ${e.code || e.message}`)));
    filho.on('exit', (c) => acabar(reject, new Error(`o servidor terminou (código ${c}) antes de responder`)));
    filho.stderr.on('data', () => { /* ignorado: pode conter segredos */ });
    filho.stdout.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!l) continue;
        let m; try { m = JSON.parse(l); } catch { continue; }
        const p = m.id != null && pend.get(m.id);
        if (p) { pend.delete(m.id); if (m.error) p.rej(new Error(m.error.message || 'erro do servidor')); else p.res(m.result); }
      }
    });
    (async () => {
      const ini = await chamar('initialize', { protocolVersion: PROTOCOLO, capabilities: {}, clientInfo: { name: 'dev-area', version: '1.0.0' } });
      filho.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      let ferramentas = []; let cursor;
      do { const r = await chamar('tools/list', cursor ? { cursor } : {}); ferramentas = ferramentas.concat(r.tools || []); cursor = r.nextCursor; } while (cursor);
      acabar(resolve, { servidor: ini?.serverInfo?.name || null, versao: ini?.serverInfo?.version || null, ferramentas });
    })().catch((e) => acabar(reject, e));
  });
}

async function testarHttp(cfg, limiteMs) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), limiteMs);
  let sessao = null; let n = 1;
  const post = async (corpo) => {
    const h = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(cfg.headers || {}) };
    if (sessao) h['mcp-session-id'] = sessao;
    const r = await fetch(cfg.url, { method: 'POST', headers: h, body: JSON.stringify(corpo), signal: ctl.signal });
    if (r.status === 401 || r.status === 403) throw new ErroMcp('o servidor exige autenticação (OAuth ou token). Conecte em claude.ai > Settings > Connectors ou informe o token nas variáveis; a Taylor não completa login.');
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    sessao = r.headers.get('mcp-session-id') || sessao;
    const tx = await r.text();
    if (!corpo.id) return null;
    const ct = r.headers.get('content-type') || '';
    const msgs = ct.includes('text/event-stream') ? tx.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => { try { return JSON.parse(l.slice(5)); } catch { return null; } }) : [JSON.parse(tx)];
    const m = msgs.find((x) => x && x.id === corpo.id);
    if (!m) throw new Error('resposta inesperada do servidor');
    if (m.error) throw new Error(m.error.message || 'erro do servidor');
    return m.result;
  };
  try {
    const ini = await post({ jsonrpc: '2.0', id: n++, method: 'initialize', params: { protocolVersion: PROTOCOLO, capabilities: {}, clientInfo: { name: 'dev-area', version: '1.0.0' } } });
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    let ferramentas = []; let cursor;
    do { const r = await post({ jsonrpc: '2.0', id: n++, method: 'tools/list', params: cursor ? { cursor } : {} }); ferramentas = ferramentas.concat(r.tools || []); cursor = r.nextCursor; } while (cursor);
    return { servidor: ini?.serverInfo?.name || null, versao: ini?.serverInfo?.version || null, ferramentas };
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`sem resposta em ${Math.round(limiteMs / 1000)}s`);
    throw e;
  } finally { clearTimeout(t); }
}

// ---- registro -----------------------------------------------------------
export function criarRegistro({ area = AREA_PADRAO(), env = process.env, agora = () => Date.now(), emitir = null } = {}) {
  const arqJson = path.join(area, 'mcp.json');
  const arqEnv = path.join(area, '.env');
  const arqLog = path.join(area, 'app', 'mcp-log.json');

  const ler = () => {
    try { const j = JSON.parse(fs.readFileSync(arqJson, 'utf8')); return ehObj(j?.servidores) ? j.servidores : {}; } catch { return {}; }
  };
  const gravar = (servidores) => {
    fs.mkdirSync(area, { recursive: true });
    fs.writeFileSync(arqJson, `${JSON.stringify({ versao: 1, servidores }, null, 2)}\n`);
  };
  const vars = () => ({ ...env, ...lerEnv(arqEnv) });
  const valoresSecretos = () => Object.values(lerEnv(arqEnv)).filter((v) => v && v.length >= 4);

  // log resumido, sem segredo: acao, nome, quando, detalhe curto (já mascarado)
  function registrar(acao, nome, detalhe = '') {
    try {
      let l = [];
      try { l = JSON.parse(fs.readFileSync(arqLog, 'utf8')); } catch { /* novo */ }
      l.push({ quando: agora(), acao, nome, detalhe: mascarar(String(detalhe), valoresSecretos()).slice(0, 300) });
      fs.mkdirSync(path.dirname(arqLog), { recursive: true });
      fs.writeFileSync(arqLog, JSON.stringify(l.slice(-500), null, 1));
    } catch { /* o log nunca derruba a ação */ }
  }
  const mudou = () => { try { emitir?.(null, { k: 'mcp' }); } catch { /* */ } };

  const publica = (nome, e) => {
    const definidas = vars();
    return {
      nome, ...e,
      variaveisStatus: (e.variaveis || []).map((v) => ({ nome: v, definida: !!definidas[v] })), // só o nome e se existe; nunca o valor
    };
  };
  const pegar = (nome) => { const e = ler()[nome]; if (!e) throw new ErroMcp(`MCP "${nome}" não existe`); return e; };

  const api = {
    arqJson, arqEnv, arqLog,

    listar() { return Object.entries(ler()).map(([n, e]) => publica(n, e)); },

    // cria SEMPRE desligado e pendente: ligar é uma ação separada (ver aprovar/ligar)
    adicionar(nome, bruta, { quem = 'taylor' } = {}) {
      const todos = ler();
      if (todos[nome]) throw new ErroMcp(`já existe um MCP "${nome}"`);
      const { entrada, avisos } = validarEntrada(nome, { ...bruta, ligado: false, pendente: true });
      entrada.criadoEm = agora();
      todos[nome] = entrada;
      gravar(todos);
      registrar('adicionar', nome, `${quem} · ${entrada.origem} · ${entrada.tipo === 'stdio' ? `${entrada.comando} ${(entrada.args || []).join(' ')}` : entrada.url}`);
      mudou();
      return { mcp: publica(nome, entrada), avisos };
    },

    // edição de campos permitidos; ligado/pendente NÃO mudam por aqui
    atualizar(nome, campos, { quem = 'usuário' } = {}) {
      const todos = ler();
      const atual = todos[nome];
      if (!atual) throw new ErroMcp(`MCP "${nome}" não existe`);
      const mescla = { ...atual };
      for (const k of ['descricao', 'comando', 'args', 'env', 'url', 'headers', 'escopo', 'fonte', 'permissoes']) if (k in campos) mescla[k] = campos[k];
      const { entrada, avisos } = validarEntrada(nome, { ...mescla, ligado: atual.ligado, pendente: atual.pendente, tipo: atual.tipo, origem: atual.origem });
      // mudar o que executa invalida o ok anterior
      const mudouExec = ['comando', 'args', 'url'].some((k) => JSON.stringify(entrada[k]) !== JSON.stringify(atual[k]));
      if (mudouExec && atual.ligado) { entrada.ligado = false; entrada.pendente = true; }
      entrada.criadoEm = atual.criadoEm;
      if (atual.ligadoEm && entrada.ligado) entrada.ligadoEm = atual.ligadoEm;
      if (atual.ultimoTeste && !mudouExec) entrada.ultimoTeste = atual.ultimoTeste; // o peso medido continua valendo se o que executa não mudou
      todos[nome] = entrada;
      gravar(todos);
      registrar('atualizar', nome, `${quem}${mudouExec ? ' · comando mudou: voltou para pendente' : ''}`);
      mudou();
      return { mcp: publica(nome, entrada), avisos };
    },

    // pendente -> ligado só com ok explícito (ok.usuario === true). ok.texto vai para o log (a frase do usuário).
    ligar(nome, ok = {}, { quem = 'taylor' } = {}) {
      const todos = ler();
      const e = todos[nome];
      if (!e) throw new ErroMcp(`MCP "${nome}" não existe`);
      if (e.pendente) {
        if (ok.usuario !== true) throw new ErroMcp(`"${nome}" está pendente de aprovação: mostre ao usuário o fornecedor, o link da documentação, o comando exato, as variáveis e as permissões, e só ligue depois do ok explícito dele (botão Aprovar na tela ou ok_do_usuario).`);
        if (!String(ok.texto || '').trim() && quem !== 'painel') throw new ErroMcp('informe em "ok_texto" o que o usuário disse ao aprovar');
      }
      const faltando = e.tipo ? resolverEntrada(e, vars()).faltando : [];
      e.pendente = false; e.ligado = true; e.ligadoEm = agora();
      todos[nome] = e;
      gravar(todos);
      registrar(ok.usuario ? 'aprovar+ligar' : 'ligar', nome, `${quem}${ok.texto ? ` · ok: ${String(ok.texto).slice(0, 120)}` : ''}${faltando.length ? ` · faltam variáveis: ${faltando.join(', ')}` : ''}`);
      mudou();
      return { mcp: publica(nome, e), faltando };
    },

    desligar(nome, { quem = 'taylor' } = {}) {
      const todos = ler();
      if (!todos[nome]) throw new ErroMcp(`MCP "${nome}" não existe`);
      todos[nome].ligado = false;
      gravar(todos);
      registrar('desligar', nome, quem);
      mudou();
      return publica(nome, todos[nome]);
    },

    escopo(nome, escopo, { quem = 'usuário' } = {}) {
      return api.atualizar(nome, { escopo }, { quem }).mcp;
    },

    remover(nome, { quem = 'taylor' } = {}) {
      const todos = ler();
      if (!todos[nome]) throw new ErroMcp(`MCP "${nome}" não existe`);
      delete todos[nome];
      gravar(todos);
      registrar('remover', nome, quem);
      mudou();
    },

    // segredos: valor só entra, nunca sai
    definirSegredo(variavel, valor, { quem = 'usuário' } = {}) {
      if (!VAR_OK.test(String(variavel || ''))) throw new ErroMcp('nome de variável inválido (use MAIUSCULAS_E_UNDERLINE)');
      if (valor == null || valor === '') { gravarEnv(arqEnv, variavel, null); registrar('segredo-removido', variavel, quem); mudou(); return { nome: variavel, definida: false }; }
      if (typeof valor !== 'string' || /[\r\n\0]/.test(valor) || valor.length > 4096) throw new ErroMcp('valor inválido (sem quebra de linha, até 4096 caracteres)');
      gravarEnv(arqEnv, variavel, valor);
      registrar('segredo-definido', variavel, quem); // nunca o valor
      mudou();
      return { nome: variavel, definida: true };
    },
    variaveisDefinidas() { return Object.keys(lerEnv(arqEnv)); },

    // mcpServers para uma sessão. destino/escopo vêm de contexto-agentes.mjs. -> { servidores, ignorados:[{nome,motivo}] }
    montar(meta) {
      const servidores = {}; const ignorados = [];
      const v = vars();
      for (const [nome, e] of Object.entries(ler())) {
        if (!e.ligado || e.pendente) continue;
        if (!entradaNoEscopo(e, meta)) continue;
        if (RESERVADOS.includes(nome)) continue;
        const r = resolverEntrada(e, v);
        if (r.faltando.length) { ignorados.push({ nome, motivo: `faltam variáveis: ${r.faltando.join(', ')}` }); continue; }
        servidores[nome] = r.cfg;
      }
      return { servidores, ignorados, destino: destinoDaSessao(meta) };
    },

    async testar(nome, { limiteMs = 25_000 } = {}) {
      const e = pegar(nome);
      if (e.pendente) throw new ErroMcp('pendente de aprovação: o teste executa o comando; aprove antes');
      const r = resolverEntrada(e, vars());
      const segredos = r.segredos;
      if (r.faltando.length) { registrar('testar', nome, `faltam variáveis: ${r.faltando.join(', ')}`); return { ok: false, erro: `faltam variáveis: ${r.faltando.join(', ')}`, faltando: r.faltando }; }
      if (e.tipo === 'sse') return { ok: false, erro: 'o teste ainda não cobre o transporte sse; use http ou confira numa conversa nova' };
      try {
        const res = e.tipo === 'stdio' ? await testarStdio(r.cfg, limiteMs) : await testarHttp(r.cfg, limiteMs);
        const tokens = estimarTokens(res.ferramentas);
        const saida = {
          ok: true, servidor: res.servidor, versao: res.versao, tokens, quando: agora(),
          ferramentas: res.ferramentas.map((t) => ({ nome: t.name, descricao: mascarar(String(t.description || '').split('\n')[0].slice(0, 160), segredos) })),
        };
        const todos = ler(); if (todos[nome]) { todos[nome].ultimoTeste = { ok: true, ferramentas: saida.ferramentas.length, tokens, quando: saida.quando }; gravar(todos); }
        registrar('testar', nome, `ok · ${saida.ferramentas.length} ferramentas · ~${tokens} tokens`);
        mudou();
        return saida;
      } catch (err) {
        const msg = mascarar(err.message, segredos);
        const todos = ler(); if (todos[nome]) { todos[nome].ultimoTeste = { ok: false, erro: msg.slice(0, 200), quando: agora() }; gravar(todos); }
        registrar('testar', nome, `falhou · ${msg}`);
        return { ok: false, erro: msg };
      }
    },

    log() { try { return JSON.parse(fs.readFileSync(arqLog, 'utf8')); } catch { return []; } },
  };
  return api;
}
