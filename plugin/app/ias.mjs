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
  claude: { nome: 'Claude', pacote: '@anthropic-ai/claude-code', bin: 'claude' },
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
export async function estadoContas() {
  const r = {};
  await Promise.all(Object.entries(IAS).map(async ([id, ia]) => {
    const v = await rodar(ia.bin, ['--version'], { timeout: 20000 });
    const versao = v.ok ? (v.out.match(/\d+\.\d+\.\d+/) || [v.out.trim()])[0] : null;
    r[id] = { id, nome: ia.nome, instalado: !!versao, versao, logado: null, como: null };
  }));
  if (r.claude.instalado) r.claude.logado = true; // a tela já roda com ele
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
    r.gemini.logado = oauth || chave;
    r.gemini.como = oauth ? 'conta Google' : chave ? 'chave de API (ambiente)' : null;
  }
  return r;
}

// abre um terminal visível para o usuário fazer o login do CLI (navegador/OAuth ou chave)
export function abrirLogin(id) {
  const ia = IAS[id];
  if (!ia?.login) throw new Error('login não suportado para esta IA');
  const cmd = [ia.bin, ...ia.login].join(' ');
  const dica = id === 'gemini' ? 'Escolha o login (conta Google ou chave), depois digite /quit.' : 'Siga o login no navegador; depois pode fechar.';
  if (WIN) {
    // linha verbatim: o Node escaparia as aspas do título do `start` (\"...\") e o Windows leria o título como programa
    spawn('cmd', [`/c start "Login ${ia.nome}" cmd /k "echo ${dica} && ${cmd}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore', windowsHide: false }).unref();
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
export function executar(id, { prompt, pasta, sessao, escrever = true, modelo, aoEvento = () => {}, sinal } = {}) {
  if (id === 'codex') return execCodex({ prompt, pasta, sessao, escrever, modelo, aoEvento, sinal });
  if (id === 'gemini') return execGemini({ prompt, pasta, sessao, escrever, modelo, aoEvento, sinal });
  return Promise.reject(new Error(`IA sem motor exec: ${id}`));
}

function processo(bin, args, { cwd, entrada, aoLinha, sinal, timeoutMs = 60 * 60_000 }) {
  return new Promise((ok) => {
    const { cmd, pre } = comando(bin);
    const p = spawn(cmd, [...pre, ...args], { cwd, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } });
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

async function execCodex({ prompt, pasta, sessao, escrever, modelo, aoEvento, sinal }) {
  // `exec resume` não aceita -s nem -C: sandbox vai por -c e a pasta pelo cwd do processo
  const comum = ['--json', '--skip-git-repo-check', '-c', `sandbox_mode="${escrever ? 'workspace-write' : 'read-only'}"`];
  // no Windows, sem isso a sandbox do Codex rejeita todo comando ("blocked by policy"), até ler arquivo
  if (WIN) comum.push('-c', 'windows.sandbox="unelevated"');
  if (modelo) comum.push('-m', modelo);
  const args = sessao ? ['exec', 'resume', ...comum, sessao, '-'] : ['exec', '-C', pasta, ...comum, '-'];
  let texto = ''; let id = sessao || null; let uso = null;
  const r = await processo('codex', args, {
    cwd: pasta, entrada: prompt, sinal,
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
  return { texto, sessao: id, uso, ok: r.codigo === 0, erro: r.codigo === 0 ? null : (r.err.split('\n').filter(Boolean).slice(-3).join(' ') || `exit ${r.codigo}`), abortado: r.abortado };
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
  return { texto, sessao: id, uso, ok: r.codigo === 0, erro: r.codigo === 0 ? null : (r.err.split('\n').filter(Boolean).slice(-3).join(' ') || `exit ${r.codigo}`), abortado: r.abortado };
}
