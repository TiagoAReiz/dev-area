// Outras IAs na tela (fase 1): Codex e Gemini pelos CLIs, em modo não interativo.
// Contas: instalado / versão / logado. Motor "exec": cada mensagem roda o CLI e continua a sessão do CLI.
// A autenticação é sempre do próprio CLI (login ou chave no ambiente dele); o app não guarda chave.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFile, execFileSync } from 'node:child_process';

const WIN = process.platform === 'win32';

export const IAS = {
  claude: { nome: 'Claude', pacote: '@anthropic-ai/claude-code', bin: 'claude', login: ['auth', 'login'] },
  codex: { nome: 'Codex', pacote: '@openai/codex', bin: 'codex', login: ['login'] },
  gemini: { nome: 'Gemini', pacote: '@google/gemini-cli', bin: 'gemini', login: [] },
};

// No Windows o npm instala .cmd, que não roda sem shell (e com shell os argumentos não são escapados).
// Então roda o JS do pacote direto no Node; fora do Windows usa o binário do PATH.
let raizNpm = null;
function npmRoot() {
  if (raizNpm !== null) return raizNpm;
  try { raizNpm = String(execFileSync(WIN ? 'cmd' : 'npm', WIN ? ['/c', 'npm', 'root', '-g'] : ['root', '-g'], { encoding: 'utf8', windowsHide: true, timeout: 15000 })).trim(); }
  catch { raizNpm = ''; }
  return raizNpm;
}
export function comando(bin) {
  if (!WIN) return { cmd: bin, pre: [] };
  const ia = Object.values(IAS).find((x) => x.bin === bin);
  const raiz = npmRoot();
  if (ia && raiz) {
    try {
      const pj = JSON.parse(fs.readFileSync(path.join(raiz, ia.pacote, 'package.json'), 'utf8'));
      const rel = typeof pj.bin === 'string' ? pj.bin : pj.bin?.[bin];
      const alvo = rel && path.join(raiz, ia.pacote, rel);
      if (alvo) return /.exe$/i.test(alvo) ? { cmd: alvo, pre: [] } : { cmd: process.execPath, pre: [alvo] };
    } catch { /* não instalado via npm */ }
  }
  return { cmd: `${bin}.exe`, pre: [] }; // instalado de outro jeito (ex.: claude nativo)
}
function rodar(bin, args, { cwd, env, timeout = 15000, entrada } = {}) {
  const { cmd, pre } = comando(bin);
  return new Promise((ok) => {
    const p = execFile(cmd, [...pre, ...args], { cwd, env, timeout, windowsHide: true, maxBuffer: 32 << 20 },
      (e, out, err) => ok({ ok: !e, codigo: e?.code ?? 0, out: String(out || ''), err: String(err || e?.message || '') }));
    if (entrada != null) p.stdin.end(entrada);
  });
}

// ---------------------------------------------------------------- contas
let cacheContas = null;
export async function estadoContas({ forcar } = {}) {
  if (!forcar && cacheContas && Date.now() - cacheContas.t < 30_000) return cacheContas.r;
  const r = {};
  await Promise.all(Object.entries(IAS).map(async ([id, ia]) => {
    const v = await rodar(ia.bin, ['--version'], { timeout: 20000 });
    const versao = v.ok ? (v.out.match(/\d+\.\d+\.\d+/) || [v.out.trim()])[0] : null;
    r[id] = { id, nome: ia.nome, instalado: !!versao, versao, logado: null, como: null };
  }));
  if (r.claude.instalado) r.claude.logado = true; // a tela já roda com ele
  cacheContas = { t: Date.now(), r };
  if (r.codex.instalado) {
    const s = await rodar('codex', ['login', 'status']);
    const t = `${s.out}\n${s.err}`;
    r.codex.logado = /logged in/i.test(t) && !/not logged in/i.test(t);
    r.codex.como = /api key/i.test(t) ? 'chave de API' : /chatgpt/i.test(t) ? 'conta ChatGPT' : null;
  }
  if (r.gemini.instalado) {
    const home = path.join(os.homedir(), '.gemini');
    const oauth = fs.existsSync(path.join(home, 'oauth_creds.json'));
    const chave = !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || process.env.GOOGLE_GENAI_USE_VERTEXAI);
    // o Google recusa a conta pessoal no Gemini CLI ("no longer supported... migrate to Antigravity"): só chave de API funciona
    r.gemini.logado = chave;
    r.gemini.como = chave ? 'chave de API (ambiente)' : null;
    if (chave && tipoAuthGemini() === 'oauth-personal') {
      r.gemini.logado = false;
      r.gemini.ajustarAuth = true;
      r.gemini.aviso = 'A chave existe, mas o Gemini CLI está configurado para o login da conta Google (recusado). Clique em "Usar a chave" para trocar.';
    }
    if (!chave) r.gemini.aviso = oauth
      ? 'O Google não aceita mais a conta pessoal no Gemini CLI. Crie uma chave no Google AI Studio, ponha em GEMINI_API_KEY (variável de ambiente do usuário) e reabra a tela.'
      : 'Gemini precisa de uma chave do Google AI Studio em GEMINI_API_KEY (variável de ambiente do usuário). Depois reabra a tela.';
  }
  return r;
}

// Terminal aberto para uma pessoa: sem as variáveis do Claude/agente. Com AI_AGENT/CLAUDECODE herdados, CLIs como o
// do Supabase entram em "modo agente" (saída JSON) e recusam pedir o código de login.
export function ambienteHumano(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !/^(CLAUDE|ANTHROPIC|DEV_AREA|AI_AGENT|CODEX_|GEMINI_CLI|MCP_)/i.test(k)));
}

// abre um terminal visível para o usuário fazer o login do CLI (navegador/OAuth ou chave)
export function abrirLogin(id, envConta = {}) {
  const ia = IAS[id];
  if (!ia?.login) throw new Error('login não suportado para esta IA');
  const cmd = [ia.bin, ...ia.login].join(' ');
  const dica = id === 'gemini' ? 'Escolha o login (conta Google ou chave), depois digite /quit.' : 'Siga o login no navegador; depois pode fechar.';
  if (WIN) {
    // linha verbatim: o Node escaparia as aspas do título do `start` (\"...\") e o Windows leria o título como programa
    spawn('cmd', [`/c start "Login ${ia.nome}" cmd /k "echo ${dica} && ${cmd}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: false, env: { ...ambienteHumano(), ...envConta } }).unref();
  } else if (process.platform === 'darwin') {
    spawn('osascript', ['-e', `tell application "Terminal" to do script "${cmd}"`], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('x-terminal-emulator', ['-e', cmd], { detached: true, stdio: 'ignore' }).unref();
  }
}

export async function instalar(id) {
  const ia = IAS[id];
  if (!ia || id === 'claude') throw new Error('IA inválida');
  const r = await new Promise((ok) => execFile(WIN ? 'cmd' : 'npm', WIN ? ['/c', 'npm', 'install', '-g', ia.pacote] : ['install', '-g', ia.pacote], { windowsHide: true, timeout: 10 * 60_000 },
    (e, out, err) => ok({ ok: !e, out: String(out || ''), err: String(err || '') })));
  raizNpm = null;
  if (!r.ok) throw new Error(`npm falhou: ${(r.err || r.out).split('\n').slice(-4).join(' ')}`);
  return estadoContas();
}

// ---------------------------------------------------------------- motor exec
// Roda uma mensagem num CLI e devolve { texto, sessao, eventos[] }. aoEvento recebe { k, ... } para a tela.
const SOBRECARGA = /\b(503|429)\b|overloaded|unavailable|resource_exhausted|quota/i;
const GEMINI_RESERVA = process.env.DEV_AREA_GEMINI_RESERVA || 'gemini-2.5-flash';

// modelo que a tela usa no Gemini quando a conversa não escolhe um (undefined = padrão do CLI)
export function modeloGeminiPadrao() {
  return process.env.DEV_AREA_GEMINI_MODELO || (process.env.GEMINI_API_KEY ? GEMINI_RESERVA : undefined);
}

// Cada execução terminada (ok ou não) é anotada aqui para o painel de limites: (id, { ok, uso, erro, modelo }).
let anotarExecucao = null;
export function aoExecutar(fn) { anotarExecucao = fn; }
function anotar(id, modelo, res, avisos = []) {
  res.avisos = avisos; // erros que o CLI mandou no fluxo (ex.: "You've hit your usage limit") e não no stderr
  if (!res.abortado) { try { anotarExecucao?.(id, { ok: res.ok, uso: res.uso, erro: [res.erro, ...(res.avisos || [])].filter(Boolean).join(' '), modelo }); } catch { /* o registro nunca derruba a conversa */ } }
  return res;
}

// total: modo "Liberado" da tela (sem sandbox, como o bypass do Claude). Sem ele, o Codex só escreve na pasta da conversa.
export function executar(id, { prompt, pasta, sessao, escrever = true, total = false, modelo, env, aoEvento: avisar = () => {}, sinal } = {}) {
  const avisos = [];
  const aoEvento = (ev) => { if (ev.k === 'aviso' && ev.nivel === 'erro') avisos.push(ev.texto); avisar(ev); };
  if (id === 'codex') return execCodex({ prompt, pasta, sessao, escrever, total, modelo, env, aoEvento, sinal }).then((r) => anotar(id, modelo, r, avisos));
  if (id === 'gemini') {
    // cota gratuita da chave: o modelo padrão vive dando 503 (e o CLI insiste ~6 min antes de desistir), então o padrão é o Flash
    modelo = modelo || modeloGeminiPadrao();
    return execGemini({ prompt, pasta, sessao, escrever, modelo, aoEvento, sinal }).then((res) => {
      anotar(id, modelo, res, avisos.splice(0));
      if (res.ok || res.abortado || modelo === GEMINI_RESERVA || !SOBRECARGA.test(res.erro || '')) return res;
      aoEvento({ k: 'aviso', texto: `modelo padrão sobrecarregado (${(res.erro.match(/\b(503|429)\b/) || ['erro'])[0]}); tentando de novo com ${GEMINI_RESERVA}` });
      return execGemini({ prompt, pasta, sessao, escrever, modelo: GEMINI_RESERVA, aoEvento, sinal }).then((r) => anotar(id, GEMINI_RESERVA, r, avisos.splice(0)));
    });
  }
  return Promise.reject(new Error(`IA sem motor exec: ${id}`));
}

function processo(bin, args, { cwd, entrada, aoLinha, sinal, env, timeoutMs = 60 * 60_000 }) {
  return new Promise((ok) => {
    const { cmd, pre } = comando(bin);
    const p = spawn(cmd, [...pre, ...args], { cwd, windowsHide: true, env: { ...process.env, ...(env || {}), NO_COLOR: '1' } });
    let buf = ''; let err = '';
    const t = setTimeout(() => matar(), timeoutMs);
    const matar = () => { try { if (WIN) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); else p.kill('SIGTERM'); } catch { /* já foi */ } };
    sinal?.addEventListener('abort', matar, { once: true });
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) aoLinha(l); }
    });
    p.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    p.on('error', (e) => { clearTimeout(t); ok({ codigo: -1, err: e.message }); });
    p.on('close', (codigo) => { clearTimeout(t); if (buf.trim()) aoLinha(buf.trim()); ok({ codigo, err, abortado: !!sinal?.aborted }); });
    p.stdin.on('error', () => {});
    p.stdin.end(entrada ?? '');
  });
}
const json = (l) => { try { return JSON.parse(l); } catch { return null; } };

async function execCodex({ prompt, pasta, sessao, escrever, total, modelo, env, aoEvento, sinal }) {
  // `exec resume` não aceita -s nem -C: sandbox vai por -c e a pasta pelo cwd do processo
  const sandbox = total && escrever ? 'danger-full-access' : escrever ? 'workspace-write' : 'read-only';
  const comum = ['--json', '--skip-git-repo-check', '-c', `sandbox_mode="${sandbox}"`];
  // no Windows, sem isso a sandbox do Codex rejeita todo comando ("blocked by policy"), até ler arquivo
  if (WIN && sandbox !== 'danger-full-access') comum.push('-c', 'windows.sandbox="unelevated"');
  if (modelo) comum.push('-m', modelo);
  const args = sessao ? ['exec', 'resume', ...comum, sessao, '-'] : ['exec', '-C', pasta, ...comum, '-'];
  let texto = ''; let id = sessao || null; let uso = null;
  const r = await processo('codex', args, {
    cwd: pasta, entrada: prompt, sinal, env,
    aoLinha: (l) => {
      const ev = json(l); if (!ev) return;
      if (ev.type === 'thread.started') id = ev.thread_id || id;
      const it = ev.item;
      if (ev.type === 'item.completed' && it) {
        if (it.type === 'agent_message' || it.item_type === 'assistant_message') { texto = it.text || texto; aoEvento({ k: 'texto', texto: it.text }); }
        else if (it.type === 'command_execution') {
          aoEvento({ k: 'ferramenta', id: it.id, nome: 'Bash', input: { command: it.command } });
          aoEvento({ k: 'resultado', id: it.id, erro: it.exit_code !== 0, saida: it.aggregated_output || '' });
        } else if (it.type === 'file_change') {
          for (const c of it.changes || []) aoEvento({ k: 'ferramenta', id: `${it.id}-${c.path}`, nome: c.kind === 'add' ? 'Write' : 'Edit', input: { file_path: c.path } });
        } else if (it.type === 'web_search') aoEvento({ k: 'ferramenta', id: it.id, nome: 'WebSearch', input: { query: it.query } });
        else if (it.type === 'mcp_tool_call') aoEvento({ k: 'ferramenta', id: it.id, nome: `mcp__${it.server}__${it.tool}`, input: it.arguments || {} });
        else if (it.type === 'reasoning' && it.text) aoEvento({ k: 'pensando', texto: it.text.slice(0, 400) });
      }
      if (ev.type === 'turn.completed') uso = ev.usage || null;
      if (ev.type === 'error' || ev.type === 'turn.failed') aoEvento({ k: 'aviso', nivel: 'erro', texto: ev.message || ev.error?.message || 'erro no Codex' });
    },
  });
  return { texto, sessao: id, uso, ok: r.codigo === 0, erro: r.codigo === 0 ? null : resumirErro(r), abortado: r.abortado };
}

async function execGemini({ prompt, pasta, sessao, escrever, modelo, aoEvento, sinal }) {
  const novo = !sessao;
  const id = sessao || crypto.randomUUID();
  // --skip-trust: a pasta foi escolhida pelo usuário na tela (sem isso o modo headless cai para "default" e recusa)
  const args = ['-o', 'stream-json', '--skip-trust', '--approval-mode', escrever ? 'yolo' : 'plan', '-p', ' '];
  args.push(...(novo ? ['--session-id', id] : ['--resume', id]));
  if (modelo) args.push('-m', modelo);
  let texto = ''; let uso = null;
  const r = await processo('gemini', args, {
    cwd: pasta, entrada: prompt, sinal,
    aoLinha: (l) => {
      const ev = json(l); if (!ev) return;
      if (ev.type === 'message' && ev.role === 'assistant') {
        texto = ev.delta ? texto + (ev.content || '') : (ev.content || texto);
        aoEvento({ k: 'delta', texto });
      } else if (ev.type === 'tool_use') {
        if (texto) { aoEvento({ k: 'texto', texto }); texto = ''; } // fecha o texto antes da ação
        const p = ev.parameters || {};
        const mapa = { run_shell_command: ['Bash', { command: p.command }], write_file: ['Write', { file_path: p.file_path }], replace: ['Edit', { file_path: p.file_path }],
          read_file: ['Read', { file_path: p.absolute_path || p.file_path }], read_many_files: ['Read', { file_path: (p.paths || []).join(', ') }],
          glob: ['Glob', { pattern: p.pattern }], search_file_content: ['Grep', { pattern: p.pattern }], google_web_search: ['WebSearch', { query: p.query }],
          web_fetch: ['WebFetch', { url: p.prompt }] };
        const [nome, input] = mapa[ev.tool_name] || [ev.tool_name || 'Ferramenta', p];
        aoEvento({ k: 'ferramenta', id: ev.tool_id, nome, input });
      } else if (ev.type === 'tool_result') aoEvento({ k: 'resultado', id: ev.tool_id, erro: ev.status === 'error', saida: typeof ev.output === 'string' ? ev.output : JSON.stringify(ev.output || ev.error || '') });
      else if (ev.type === 'result') uso = ev.stats || null;
      else if (ev.type === 'error') aoEvento({ k: 'aviso', nivel: 'erro', texto: ev.message || 'erro no Gemini' });
    },
  });
  if (texto) aoEvento({ k: 'texto', texto });
  return { texto, sessao: id, uso, ok: r.codigo === 0, erro: r.codigo === 0 ? null : resumirErro(r), abortado: r.abortado };
}

// ---------------------------------------------------------------- VS Code
// Abre a pasta da conversa (ou worktree) no VS Code. No Windows roda o cli.js do VS Code direto (sem .cmd/shell).
export function vscode() {
  if (WIN) {
    for (const base of [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Programs', 'Microsoft VS Code'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft VS Code')]) {
      const exe = path.join(base, 'Code.exe');
      // versões novas guardam o app numa subpasta com hash: o caminho certo está no lançador bin/code.cmd
      let cli = path.join(base, 'resources', 'app', 'out', 'cli.js');
      try {
        const m = fs.readFileSync(path.join(base, 'bin', 'code.cmd'), 'utf8').match(/%~dp0\.\.\\([^"]+cli\.js)/);
        if (m) cli = path.join(base, m[1]);
      } catch { /* sem lançador */ }
      if (fs.existsSync(exe) && fs.existsSync(cli)) return { cmd: exe, pre: [cli], env: { ELECTRON_RUN_AS_NODE: '1' } };
    }
    return null;
  }
  for (const p of ['/usr/local/bin/code', '/usr/bin/code', '/opt/homebrew/bin/code', '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code']) {
    if (fs.existsSync(p)) return { cmd: p, pre: [], env: {} };
  }
  return null;
}

export function abrirNoVscode(pasta) {
  const vs = vscode();
  if (!vs) throw new Error('VS Code não encontrado neste computador');
  if (!pasta || !fs.existsSync(pasta)) throw new Error('pasta inválida');
  spawn(vs.cmd, [...vs.pre, pasta], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, VSCODE_DEV: '', ...vs.env } }).unref();
}

// Abre um arquivo numa linha (code -g arquivo:linha) dentro da pasta do projeto. O arquivo precisa ficar dentro da pasta.
export function abrirArquivoNoVscode(pasta, arquivo, linha = 1) {
  const vs = vscode();
  if (!vs) throw new Error('VS Code não encontrado neste computador');
  if (!pasta || !fs.existsSync(pasta)) throw new Error('pasta inválida');
  const alvo = path.resolve(pasta, String(arquivo || ''));
  const rel = path.relative(path.resolve(pasta), alvo);
  if (!arquivo || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('arquivo fora da pasta do projeto');
  if (!fs.existsSync(alvo) || !fs.statSync(alvo).isFile()) throw new Error('arquivo não existe');
  const n = Math.max(1, Math.floor(Number(linha) || 1));
  spawn(vs.cmd, [...vs.pre, pasta, '-g', `${alvo}:${n}`], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, VSCODE_DEV: '', ...vs.env } }).unref();
}

const RUIDO = /ripgrep is not available|mcp issues detected|falling back to greptool|^\s*at /i;
function resumirErro(r) {
  return r.err.split('\n').filter((l) => l.trim() && !RUIDO.test(l)).slice(-3).join(' ') || `exit ${r.codigo}`;
}
// mensagem amigável para bloqueios conhecidos (conta recusada, modelo inválido para a conta)
export function motivoIndisponivel(id, erro) {
  const e = String(erro || '');
  if (id === 'gemini' && /no longer supported|migrate to the antigravity/i.test(e)) {
    return 'O Google não aceita mais a conta pessoal no Gemini CLI. Use uma chave do Google AI Studio em GEMINI_API_KEY.';
  }
  if (/model is not supported/i.test(e)) return `${IAS[id]?.nome || id}: modelo não suportado para esta conta (${e.slice(0, 160)})`;
  if (/not logged in|unauthorized|401|login/i.test(e)) return `${IAS[id]?.nome || id} não está logado: abra 🔑 Contas`;
  return null;
}

// tipo de login fixado no ~/.gemini/settings.json (o CLI ignora a chave se estiver em oauth-personal)
function arqConfigGemini() { return path.join(os.homedir(), '.gemini', 'settings.json'); }
export function tipoAuthGemini() {
  try { const s = JSON.parse(fs.readFileSync(arqConfigGemini(), 'utf8')); return s.security?.auth?.selectedType || s.selectedAuthType || null; } catch { return null; }
}
export function usarChaveNoGemini() {
  const f = arqConfigGemini();
  let s = {};
  try { s = JSON.parse(fs.readFileSync(f, 'utf8')); fs.copyFileSync(f, `${f}.bak-devarea`); } catch { fs.mkdirSync(path.dirname(f), { recursive: true }); }
  s.security = { ...(s.security || {}), auth: { ...(s.security?.auth || {}), selectedType: 'gemini-api-key' } };
  fs.writeFileSync(f, JSON.stringify(s, null, 2));
  cacheContas = null;
}
