// Servidor local da tela do dev-area. Só escuta em 127.0.0.1 e exige o cookie de acesso.
// Uso: node server.mjs   (normalmente iniciado pelo abrir.mjs)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Sessoes, Erro400 } from './sessoes.mjs';
import { Vigias, ErroVigia, TIPOS as TIPOS_VIGIA } from './vigias.mjs';
import { ferramentasDeVigia } from './ferramentas-mcp.mjs';
import { execFile } from 'node:child_process';
import { Rede, ehLocal, ehPrivado, nomeDoAparelho, ipsDaRede, estadoTailscale, ligarServeTailscale, instalarTailscale, loginTailscale, abrirNoNavegador } from './rede.mjs';
import { ErroGit, raizDoRepo } from './git.mjs';
import { Tarefas, ErroTarefa } from './tarefas.mjs';
import { Previews, ErroPreview, sugerirComando } from './preview.mjs';
import { Projetos, workfolderPadrao } from './projetos.mjs';
import { criarProjeto, problemaNoNome, ErroProjeto } from './criar-projeto.mjs';
import { Voz, NOTA_VOZ } from './voz.mjs';
import { estadoContas, abrirLogin, instalar as instalarIa, IAS, abrirNoVscode, usarChaveNoGemini, aoExecutar, comando, modeloGeminiPadrao } from './ias.mjs';
import { Contas, ErroConta, statusLogin } from './contas.mjs';
import { RegistroUso, ultimoSnapshotCodex, limitesCodexAoVivo, itemClaude, itemCodex, itemGemini } from './limites.mjs';
import { Atualizador, ErroAtualizacao, escutar } from './atualizar.mjs';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.resolve(AQUI, '..');
const DADOS = () => process.env.DEV_AREA_DADOS || path.join(process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area'), 'dados');
const AREA = process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area');
const APP = path.join(AREA, 'app');
const PORTA = Number(process.env.DEV_AREA_PORTA || 4848);
// Cookie por porta: cookies não separam portas, então um servidor de teste em outra porta sobrescreveria o acesso da tela real.
const COOKIE = `devarea_${PORTA}`;
const VERSAO = JSON.parse(fs.readFileSync(path.join(AQUI, 'package.json'), 'utf8')).version;
fs.mkdirSync(APP, { recursive: true });

// Token de acesso: protege a API contra outros sites abertos no navegador.
const arqToken = path.join(APP, 'token');
if (!fs.existsSync(arqToken)) fs.writeFileSync(arqToken, crypto.randomBytes(24).toString('hex'), { mode: 0o600 });
const TOKEN = fs.readFileSync(arqToken, 'utf8').trim();

const clientes = new Set();
let tarefas;
const emitir = (sid, ev) => {
  if (ev.k === 'meta' && tarefas) tarefas.aoMudarConversa(ev.meta);
  const linha = `data: ${JSON.stringify({ sid, ev })}\n\n`;
  for (const res of clientes) res.write(linha);
};
let vigias;
const contas = new Contas({ arquivo: path.join(APP, 'contas.json'), raiz: path.join(AREA, 'contas') });
const sessoes = new Sessoes({ contas, dir: path.join(APP, 'sessoes'), pluginDir: PLUGIN, emitir,
  mcp: (sessao) => ferramentasDeVigia({ vigias, sessao, aoCriar: (v) => anotarVigia(v, 'criado') }) });

// Quando um vigia dispara: manda a instrução para a conversa de origem (ou abre uma nova na pasta).
async function dispararVigia(v, r) {
  const texto = `🔔 Vigia "${v.titulo}" disparou.

${r.resumo || r.situacao}

${v.entao && !r.semAcao
    ? `O que você pediu para fazer agora: ${v.entao}`
    : 'Me conte em 1-2 frases o que aconteceu e se precisa de algo meu.'}`;
  let s = v.conversa && sessoes.pegar(v.conversa);
  if (!s && v.pasta && fs.existsSync(v.pasta)) {
    s = await sessoes.criar({ pasta: v.pasta, titulo: `🔔 ${v.titulo}` });
    v.conversa = s.meta.id;
  }
  if (!s) return;
  s.enviar({ texto, conteudo: [{ type: 'text', text: texto }], anexos: [], origem: 'vigia' });
}
function anotarVigia(v, acao, resumo) {
  const s = v.conversa && sessoes.pegar(v.conversa);
  if (s) s.registrar({ k: 'vigia', acao, id: v.id, titulo: v.titulo, entao: v.entao, resumo });
}
// Uso da assinatura: atualiza ao fim de cada resposta (com folga), quando chega aviso de limite, e a cada 3 min com a tela aberta.
let tUso;
const publicarUso = (forcar = true) => {
  clearTimeout(tUso);
  tUso = setTimeout(async () => {
    const uso = await sessoes.uso({ forcar }).catch(() => null);
    if (uso) emitir(null, { k: 'uso', uso });
  }, 2500);
};
sessoes.aoTerminarTurno = () => publicarUso();
sessoes.aoLimite = (info) => { emitir(null, { k: 'limite', info }); publicarUso(); };
setInterval(() => { if (clientes.size) publicarUso(false); }, 3 * 60_000).unref();

// Painel de limites: Claude (uso da assinatura já buscado acima), Codex (app-server ou logs de sessão) e Gemini (contagem local).
const registroUso = new RegistroUso({ arquivo: path.join(APP, 'limites.json') });
let cacheCodex = null;
aoExecutar((ia, r) => {
  const erro = registroUso.anotar(ia, r);
  if (ia === 'codex') cacheCodex = null; // o Codex acabou de mudar o uso
  emitir(null, { k: 'limites', ia, erro });
});
async function limitesCodex(forcar) {
  if (!forcar && cacheCodex && Date.now() - cacheCodex.t < 5 * 60_000) return cacheCodex.r;
  const vivo = await limitesCodexAoVivo({ comando }).catch(() => null);
  const r = { vivo, log: vivo ? null : ultimoSnapshotCodex() };
  cacheCodex = { t: Date.now(), r };
  return r;
}
async function montarLimites(forcar) {
  const ate = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), ms))]);
  const [contas, uso] = await Promise.all([
    estadoContas({ forcar }).catch(() => ({})),
    ate(sessoes.uso({ forcar }).catch(() => null), 25_000),
  ]);
  const codex = contas.codex?.instalado ? await limitesCodex(forcar) : { vivo: null, log: null };
  const ias = [itemClaude(uso, contas.claude)];
  ias.push(itemCodex({ conta: contas.codex, ...codex, registro: registroUso }));
  ias.push(itemGemini({ conta: contas.gemini, registro: registroUso, modelo: modeloGeminiPadrao() || 'padrão do CLI', limiteDia: process.env.DEV_AREA_GEMINI_LIMITE_DIA }));
  for (const it of ias) it.instalado = contas[it.id] ? !!contas[it.id].instalado : it.id === 'claude';
  return { ias, atualizado: Date.now() };
}

tarefas = new Tarefas({ arquivo: path.join(APP, 'tarefas.json'), emitir: (ev) => emitir(null, ev) });
const previews = new Previews({ arquivoConfig: path.join(APP, 'preview.json'), emitir });

// Inicia um card: 1 conversa, ou N versões (melhor de N), cada uma em worktree própria quando o projeto é git.
async function iniciarTarefa(t, { versoes = 1, modelos = [], ias = [], modo } = {}) {
  if (t.coluna === 'rodando' && t.conversas.some((c) => ['trabalhando', 'esperando'].includes(sessoes.pegar(c.id)?.meta.status))) throw new Erro400('essa tarefa já está rodando');
  const n = Math.max(1, Math.min(4, Number(versoes) || 1));
  const git = !!(await raizDoRepo(t.pasta));
  if (n > 1 && !git) throw new Erro400('melhor de N precisa de um repositório git (cada versão roda na sua branch)');
  const novas = [];
  for (let i = 0; i < n; i++) {
    const ia = IAS[ias[i]] ? ias[i] : 'claude';
    const modelo = ia === 'claude' ? (modelos[i] || t.modelo || '') : '';
    const rotulo = ia !== 'claude' ? IAS[ia].nome : modelo;
    const titulo = n > 1 ? `${t.titulo} · v${i + 1}${rotulo ? ` (${rotulo})` : ''}` : t.titulo;
    const s = await sessoes.criar({ pasta: t.pasta, modelo, modo: modo || 'acceptEdits', titulo, worktree: git, ia });
    s.meta.tarefa = t.id;
    s.salvarMeta();
    const texto = tarefas.pedido(t, { versao: i + 1, total: n });
    s.enviar({ texto, conteudo: [{ type: 'text', text: texto }] });
    novas.push({ id: s.meta.id, versao: i + 1, modelo, ia, status: 'trabalhando' });
  }
  t.conversas = novas;
  t.escolhida = n === 1 ? novas[0].id : null;
  return tarefas.mudar(t.id, { coluna: 'rodando' });
}

// Melhor de N: fica com uma versão; as outras perdem a worktree e são arquivadas.
async function escolherVersao(t, conversa) {
  if (!t.conversas.some((c) => c.id === conversa)) throw new Erro400('essa conversa não é desta tarefa');
  const avisos = [];
  for (const c of t.conversas) {
    if (c.id === conversa) continue;
    const s = sessoes.pegar(c.id);
    if (!s) continue;
    try { if (s.meta.worktree && !s.meta.worktree.removida) await s.removerWorktree(); else await s.configurar({ arquivada: true }); }
    catch (e) { avisos.push(`v${c.versao}: ${e.message}`); }
  }
  t.conversas = t.conversas.filter((c) => c.id === conversa);
  return { tarefa: tarefas.mudar(t.id, { escolhida: conversa }), avisos };
}

// Atualização rápida: baixa a versão nova e troca este servidor por ela na mesma porta (ver atualizar.mjs).
const atualizador = new Atualizador({ versaoAtual: VERSAO, appDir: AQUI, porta: PORTA, arqPendente: path.join(APP, 'atualizacao.json'),
  arqLog: path.join(APP, 'servidor.log'), sessoes: () => sessoes.lista(), emitir: (ev) => emitir(null, ev), encerrar: () => encerrarServidor() });

vigias = new Vigias({ arquivo: path.join(APP, 'vigias.json'), pluginDir: PLUGIN, disparar: dispararVigia,
  emitir: (ev) => { emitir(null, ev); if (ev.acao === 'cancelado') anotarVigia(ev.vigia, 'cancelado'); } });

// Auto merge: mergeia agora se o PR estiver pronto; senão cria um vigia que mergeia quando ficar pronto.
// Sem PR ainda: pede ao Claude para abrir (no formato do perfil) e ligar o auto merge.
async function autoMerge(s, metodo = 'merge') {
  const cwd = s.meta.pasta;
  let pr = null;
  try { pr = JSON.parse(await rodar('gh', ['pr', 'view', '--json', 'number,url,state,mergeStateStatus,reviewDecision,title'], cwd) || 'null'); } catch { pr = null; }
  if (!pr) {
    const texto = `Abra o PR desta branch (siga a skill pr e o meu perfil). Assim que estiver aberto, ligue o auto merge: crie um vigia com vigia_criar (tipo pr, quando pronto-merge, acao merge, metodo ${metodo}) para mergear sozinho quando aprovarem e o CI passar.`;
    s.enviar({ texto, conteudo: [{ type: 'text', text: texto }] });
    return { semPr: true };
  }
  if (pr.state !== 'OPEN') throw new Erro400(`o PR #${pr.number} está ${pr.state === 'MERGED' ? 'mergeado' : 'fechado'}`);
  const repo = pr.url.match(/github\.com\/([^/]+\/[^/]+)\/pull/)?.[1];
  // cria o vigia: se já estiver pronto, ele mergeia na hora (a checagem inicial dispara)
  const v = await vigias.criar({ tipo: 'pr', quando: 'pronto-merge', acao: 'merge', metodo, alvo: { pr: String(pr.number), repo },
    titulo: `Auto merge PR #${pr.number}`, conversa: s.meta.id, pasta: s.meta.pasta, horas: 24 * 14 });
  anotarVigia(v, 'criado');
  return { pr: pr.number, url: pr.url, vigia: v.id, estado: v.estado, situacao: v.situacao };
}

// Contexto git/GitHub de uma pasta (para pré-preencher vigias de PR/CI)
const rodar = (cmd, args, cwd) => new Promise((ok) => execFile(cmd, args, { cwd, timeout: 15000, windowsHide: true }, (e, out) => ok(e ? '' : String(out).trim())));
async function contexto(pasta) {
  if (!pasta || !fs.existsSync(pasta)) return {};
  const [branch, prJson] = await Promise.all([
    rodar('git', ['rev-parse', '--abbrev-ref', 'HEAD'], pasta),
    rodar('gh', ['pr', 'view', '--json', 'number,title,url'], pasta),
  ]);
  let pr = null;
  try { pr = prJson ? JSON.parse(prJson) : null; } catch { /* sem PR */ }
  const repo = pr?.url?.match(/github\.com\/([^/]+\/[^/]+)\/pull/)?.[1] || (await rodar('gh', ['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner'], pasta));
  return { branch, pr, repo };
}

// ---- utilitários HTTP -------------------------------------------------------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };

function json(res, status, corpo) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(corpo));
}
function lerCorpo(req, limite = 300 * 1024 * 1024) {
  return new Promise((ok, falha) => {
    const partes = [];
    let tam = 0;
    req.on('data', (c) => { tam += c.length; if (tam > limite) { falha(new Erro400('arquivo grande demais (máx. 300 MB)')); req.destroy(); } else partes.push(c); });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', falha);
  });
}
const lerJson = async (req) => { const b = await lerCorpo(req, 5 * 1024 * 1024); return b.length ? JSON.parse(b.toString('utf8')) : {}; };
function cookie(req, nome) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${nome}=([^;]+)`));
  return m ? m[1] : null;
}
// Quem fez o pedido. Um repasse local (tailscale serve / proxy) chega de 127.0.0.1 mas NÃO é o dono do computador:
// vale o IP do cliente que o proxy informa, e ele precisa de chave de aparelho como qualquer celular.
function origemReq(req) {
  const sock = req.socket.remoteAddress;
  if (!ehLocal(sock)) return sock;
  const ts = req.headers['tailscale-user-login'];
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (ts || xff) return xff && !ehLocal(xff) ? xff : 'proxy';
  return sock;
}
const ehLocalReq = (req) => ehLocal(origemReq(req));

function autorizado(req) {
  const c = cookie(req, COOKIE);
  if (!c) return false;
  const local = ehLocalReq(req);
  const okToken = local && c.length === TOKEN.length && crypto.timingSafeEqual(Buffer.from(c), Buffer.from(TOKEN));
  if (!okToken && !(rede.cfg.ativo && rede.aparelhoValido(c, origemReq(req)))) return false;
  if (req.method !== 'GET') {
    // mesma origem: o Origin tem que ser o próprio endereço que o navegador usou
    const origem = req.headers.origin;
    const hosts = [req.headers.host, req.headers['x-forwarded-host']].filter(Boolean);
    if (origem && !hosts.some((h) => origem === `http://${h}` || origem === `https://${h}`)) return false;
  }
  return true;
}
const soLocal = (req, res) => {
  if (ehLocalReq(req)) return true;
  json(res, 403, { erro: 'isso só pode ser feito no próprio computador' });
  return false;
};
function servirArquivo(res, arq, extra = {}) {
  fs.stat(arq, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end('não encontrado'); }
    res.writeHead(200, { 'content-type': TIPOS[path.extname(arq).toLowerCase()] || 'application/octet-stream',
      'content-length': st.size, 'cache-control': 'no-store', ...extra });
    fs.createReadStream(arq).pipe(res);
  });
}
const dentro = (raiz, alvo) => { const r = path.relative(raiz, alvo); return r && !r.startsWith('..') && !path.isAbsolute(r); };

// ---- anexos -----------------------------------------------------------------
const IMAGENS = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
async function salvarAnexo(sessao, req) {
  const nome = decodeURIComponent(String(req.headers['x-nome'] || 'arquivo')).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 120) || 'arquivo';
  const tipo = String(req.headers['content-type'] || 'application/octet-stream').split(';')[0];
  const dados = await lerCorpo(req);
  const dir = path.join(APP, 'anexos', sessao.meta.id);
  fs.mkdirSync(dir, { recursive: true });
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const arq = path.join(dir, `${id}-${nome}`);
  fs.writeFileSync(arq, dados);
  return { id, nome, tipo, tamanho: dados.length, caminho: arq, url: `/anexos/${sessao.meta.id}/${path.basename(arq)}` };
}
function montarConteudo(sessao, texto, idsAnexos) {
  const dir = path.join(APP, 'anexos', sessao.meta.id);
  const anexos = [];
  const blocos = [];
  const notas = [];
  for (const id of idsAnexos || []) {
    const arqNome = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.startsWith(`${id}-`)) : null;
    if (!arqNome) continue;
    const arq = path.join(dir, arqNome);
    const nome = arqNome.slice(id.length + 1);
    const ext = path.extname(nome).toLowerCase();
    const tipo = TIPOS[ext] || 'application/octet-stream';
    const tam = fs.statSync(arq).size;
    anexos.push({ nome, tipo, url: `/anexos/${sessao.meta.id}/${arqNome}` });
    const caminho = arq.replace(/\\/g, '/');
    if (IMAGENS.has(tipo) && tam <= 5 * 1024 * 1024) {
      blocos.push({ type: 'image', source: { type: 'base64', media_type: tipo, data: fs.readFileSync(arq).toString('base64') } });
      notas.push(`- imagem "${nome}" (acima; arquivo em ${caminho})`);
    } else if (tipo === 'application/pdf' && tam <= 25 * 1024 * 1024) {
      blocos.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: fs.readFileSync(arq).toString('base64') }, title: nome });
      notas.push(`- PDF "${nome}" (acima; arquivo em ${caminho})`);
    } else if (tipo.startsWith('video/')) {
      notas.push(`- vídeo "${nome}" em ${caminho}: para entender, extraia os quadros com a ferramenta de vídeo da tela`);
    } else {
      notas.push(`- arquivo "${nome}" (${Math.round(tam / 1024)} KB) em ${caminho}: leia se precisar`);
    }
  }
  let txt = texto || '';
  if (notas.length) txt += `${txt ? '\n\n' : ''}Anexos:\n${notas.join('\n')}`;
  blocos.push({ type: 'text', text: txt || '(sem texto)' });
  return { conteudo: blocos, anexos };
}

// ---- pastas e sessões do terminal ----------------------------------------------
let cacheRepos = null;
function reposConhecidos() {
  if (cacheRepos && Date.now() - cacheRepos.t < 60_000) return cacheRepos.lista;
  const home = os.homedir();
  const achados = new Set();
  const varrer = (dir, prof) => {
    let itens = [];
    try { itens = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (itens.some((i) => i.name === '.git')) { achados.add(dir); return; }
    if (prof === 0) return;
    for (const i of itens) {
      if (!i.isDirectory() || i.name.startsWith('.') || ['node_modules', 'AppData', 'Library', 'Application Data'].includes(i.name)) continue;
      varrer(path.join(dir, i.name), prof - 1);
    }
  };
  varrer(home, 3);
  cacheRepos = { t: Date.now(), lista: [...achados] };
  return cacheRepos.lista;
}
const voz = new Voz(AREA);
const projetos = new Projetos({
  // worktrees das conversas ficam de fora: vale o repo principal
  pastasLocais: () => [...sessoes.lista().map((s) => s.worktree?.raiz || s.pasta), ...tarefas.todas().map((t) => t.pasta),
    ...sessoesTerminal().map((s) => s.pasta).filter((p) => p && !p.includes(`${path.sep}worktrees${path.sep}`)), ...reposConhecidos()],
  workfolder: () => sessoes.config().workfolder || workfolderPadrao(),
});
function sugerirPastas(q) {
  const recentes = sessoes.lista().map((s) => s.pasta);
  for (const s of sessoesTerminal()) if (s.pasta) recentes.push(s.pasta);
  if (q && (path.isAbsolute(q) || q.startsWith('~'))) {
    const abs = q.startsWith('~') ? path.join(os.homedir(), q.slice(1)) : q;
    const pai = /[\\/]$/.test(abs) ? abs : path.dirname(abs);
    const prefixo = /[\\/]$/.test(abs) ? '' : path.basename(abs).toLowerCase();
    try {
      return fs.readdirSync(pai, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name.toLowerCase().startsWith(prefixo))
        .slice(0, 30).map((d) => path.join(pai, d.name));
    } catch { return []; }
  }
  const todos = [...new Set([...recentes, ...reposConhecidos()])];
  const f = (q || '').toLowerCase();
  return todos.filter((p) => !f || p.toLowerCase().includes(f)).slice(0, 30);
}
// Sessões do Claude Code abertas no terminal (vêm dos hooks do plugin em ~/.dev-area/sessoes/*.log)
function sessoesTerminal() {
  const dir = path.join(AREA, 'sessoes');
  if (!fs.existsSync(dir)) return [];
  const daTela = sessoes.claudeSids();
  const lista = [];
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.log')) continue;
    const sid = f.slice(0, -4);
    if (daTela.has(sid)) continue;
    let linhas;
    try { linhas = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { continue; }
    const s = { sid, status: 'trabalhando', agentes: 0, t: 0 };
    const ag = new Set();
    for (const e of linhas) {
      s.t = Math.max(s.t, e.t * 1000);
      if (e.cwd) s.pasta = e.cwd;
      if (e.e === 'prompt') { s.pedido = e.v; s.status = 'trabalhando'; }
      if (e.e === 'retomou' || e.e === 'skill') s.status = 'trabalhando';
      if (e.e === 'skill') s.padrao = e.v.replace(/^dev-area:/, '');
      if (e.e === 'agente+') ag.add(e.id || e.v);
      if (e.e === 'agente-') ag.delete(e.id || e.v);
      if (e.e === 'aviso') s.status = 'esperando';
      if (e.e === 'parou') { s.status = 'pronta'; ag.clear(); }
      if (e.e === 'fim') s.fim = true;
    }
    s.agentes = ag.size;
    if (s.fim || Date.now() - s.t > 12 * 3600 * 1000) continue;
    if (s.status === 'trabalhando' && Date.now() - s.t > 30 * 60 * 1000) s.status = 'parada';
    lista.push(s);
  }
  return lista.sort((a, b) => b.t - a.t);
}

// ---- rotas --------------------------------------------------------------------
const WEB = path.join(AQUI, 'web');
async function rotear(req, res) {
  const url = new URL(req.url, `http://127.0.0.1:${PORTA}`);
  const p = url.pathname;

  if (p === '/api/saude') return json(res, 200, { ok: true, versao: VERSAO, pid: process.pid });
  if (p === '/parear') {
    const chave = rede.cfg.ativo && rede.usarCodigo(url.searchParams.get('c'), { nome: nomeDoAparelho(req.headers['user-agent']), ip: origemReq(req) });
    if (!chave) { res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<p style="font-family:sans-serif;padding:20px">Código expirado ou já usado. Gere um QR novo no computador (dev-area → Celular).</p>'); }
    emitir(null, { k: 'rede', rede: rede.publico() });
    res.writeHead(302, { 'set-cookie': `${COOKIE}=${chave}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000${req.headers['x-forwarded-proto'] === 'https' || req.headers['tailscale-user-login'] ? '; Secure' : ''}`, location: '/' });
    return res.end();
  }
  if (p === '/entrar') {
    if (!ehLocalReq(req) || url.searchParams.get('t') !== TOKEN) { res.writeHead(403); return res.end('link de acesso inválido: abra pela tela do dev-area'); }
    res.writeHead(302, { 'set-cookie': `${COOKIE}=${TOKEN}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`, location: '/' });
    return res.end();
  }
  if (!autorizado(req)) {
    if (p.startsWith('/api/')) return json(res, 401, { erro: 'sem acesso: reabra a tela pelo atalho dev-area' });
    res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
    return res.end('<p style="font-family:sans-serif">Abra a tela pelo atalho do dev-area (ou peça ao Claude: "abre a tela do dev-area").</p>');
  }

  // estáticos
  if (req.method === 'GET' && !p.startsWith('/api/') && !p.startsWith('/anexos/')) {
    const arq = path.join(WEB, p === '/' ? 'index.html' : p);
    if (!dentro(WEB, arq) && arq !== path.join(WEB, 'index.html')) { res.writeHead(404); return res.end(); }
    return servirArquivo(res, arq);
  }
  if (req.method === 'GET' && p.startsWith('/anexos/')) {
    const raiz = path.join(APP, 'anexos');
    const arq = path.join(raiz, ...p.split('/').slice(2).map(decodeURIComponent));
    if (!dentro(raiz, arq)) { res.writeHead(404); return res.end(); }
    return servirArquivo(res, arq);
  }

  if (p === '/api/eventos') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(': ok\n\n');
    clientes.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 20000);
    req.on('close', () => { clearInterval(ping); clientes.delete(res); });
    return;
  }
  if (p === '/api/estado' && req.method === 'GET') {
    return json(res, 200, { local: ehLocalReq(req), versao: VERSAO, atualizacao: atualizador.estado(), sessoes: sessoes.lista(), terminal: sessoesTerminal(), vigias: vigias.todas(), tiposVigia: TIPOS_VIGIA, tarefas: tarefas.todas(), contas: contas.publico(), config: sessoes.config(), home: os.homedir() });
  }
  if (p === '/api/contas' && req.method === 'GET') {
    const extras = contas.publico();
    // login de cada conta (o CLI responde rodando com a pasta da conta; nada de ler credenciais)
    await Promise.all(Object.entries(extras).flatMap(([ia, lista]) => lista.map(async (x) => {
      Object.assign(x, await statusLogin(ia, contas.ambiente(ia, x.id), comando));
    })));
    return json(res, 200, { contas: await estadoContas({ forcar: url.searchParams.has('forcar') }), extras });
  }
  const mx = p.match(/^\/api\/contas\/(claude|codex)\/extra(?:\/([a-f0-9]+))?(?:\/(login|padrao))?$/);
  if (mx) {
    if (!soLocal(req, res)) return;
    try {
      const [, ia, id, acao] = mx;
      const alvo = id === '0' ? null : id; // "0" = conta principal
      if (!id && req.method === 'POST') { const b = await lerJson(req); const conta = contas.criar(ia, b.nome); abrirLogin(ia, contas.ambiente(ia, conta.id)); emitir(null, { k: 'contas' }); return json(res, 200, { conta, extras: contas.publico() }); }
      if (id && acao === 'login' && req.method === 'POST') { abrirLogin(ia, contas.ambiente(ia, alvo)); return json(res, 200, { ok: true }); }
      if (id && acao === 'padrao' && req.method === 'POST') { contas.definirPadrao(ia, alvo); emitir(null, { k: 'contas' }); return json(res, 200, { extras: contas.publico() }); }
      if (id && !acao && req.method === 'DELETE') { contas.remover(ia, id); emitir(null, { k: 'contas' }); return json(res, 200, { extras: contas.publico() }); }
    } catch (e) { return json(res, e instanceof ErroConta ? 400 : 500, { erro: e.message }); }
  }
  if (p === '/api/contas/gemini/usar-chave' && req.method === 'POST') {
    if (!ehLocalReq(req)) return json(res, 403, { erro: 'só no computador' });
    usarChaveNoGemini();
    return json(res, 200, { contas: await estadoContas({ forcar: true }) });
  }
  const mc = p.match(/^\/api\/contas\/(codex|gemini)\/(login|instalar)$/);
  if (mc && req.method === 'POST') {
    if (!ehLocalReq(req)) return json(res, 403, { erro: 'só no computador' });
    try {
      if (mc[2] === 'login') { abrirLogin(mc[1]); return json(res, 200, { ok: true }); }
      return json(res, 200, { contas: await instalarIa(mc[1]) });
    } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/vscode' && req.method === 'POST') {
    if (!ehLocalReq(req)) return json(res, 403, { erro: 'só no computador' });
    const b = await lerJson(req);
    const s = b.sessao ? sessoes.pegar(b.sessao) : null;
    const t = b.tarefa ? tarefas.pegar(b.tarefa) : null;
    const pasta = s ? s.meta.pasta : t ? (sessoes.pegar(t.escolhida || t.conversas?.[0]?.id)?.meta.pasta || t.pasta) : b.pasta;
    try { abrirNoVscode(pasta); return json(res, 200, { ok: true, pasta }); } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/voz' && req.method === 'GET') return json(res, 200, voz.estado());
  if (p === '/api/voz/falar' && req.method === 'POST') {
    try {
      const wav = await voz.falar((await lerJson(req)).texto);
      res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length, 'cache-control': 'no-store' });
      return res.end(wav);
    } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/projetos' && req.method === 'GET') return json(res, 200, await projetos.listar({ forcar: url.searchParams.has('forcar') }));
  if (p === '/api/projetos/novo' && req.method === 'GET') {
    const wf = sessoes.config().workfolder || workfolderPadrao();
    const nome = url.searchParams.get('nome') || '';
    return json(res, 200, { workfolder: wf, problema: nome ? problemaNoNome(nome, { workfolder: wf, dados: DADOS() }) : null });
  }
  if (p === '/api/projetos/novo' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    const b = await lerJson(req);
    try {
      const r = await criarProjeto({ nome: b.nome, descricao: String(b.descricao || '').slice(0, 300), visibilidade: b.visibilidade || 'privado',
        workfolder: sessoes.config().workfolder || workfolderPadrao(), dados: DADOS(), modelos: path.join(PLUGIN, 'templates'),
        progresso: (texto) => emitir(null, { k: 'projeto-novo', texto }) });
      return json(res, 200, r);
    } catch (e) { return json(res, e instanceof ErroProjeto ? 400 : 500, { erro: e.message }); }
  }
  if (p === '/api/projetos/clonar' && req.method === 'POST') {
    try { return json(res, 200, await projetos.clonar((await lerJson(req)).repo)); } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/pastas') return json(res, 200, { pastas: sugerirPastas(url.searchParams.get('q') || '') });
  if (p === '/api/sessoes' && req.method === 'POST') {
    const b = await lerJson(req);
    const s = await sessoes.criar({ pasta: b.pasta?.replace(/^~/, os.homedir()), modelo: b.modelo, modo: b.modo, retomar: b.retomar, titulo: b.titulo, worktree: !!b.worktree, effort: b.effort, ia: b.ia || undefined });
    return json(res, 200, { sessao: s.publica() });
  }
  if (p === '/api/contexto') return json(res, 200, await contexto(url.searchParams.get('pasta')));
  if (p === '/api/config' && req.method === 'GET') return json(res, 200, { config: sessoes.config() });
  if (p === '/api/config' && req.method === 'PATCH') { const c = sessoes.salvarConfig(await lerJson(req)); emitir(null, { k: 'config', config: c }); return json(res, 200, { config: c }); }
  if (p === '/api/busca') return json(res, 200, { resultados: sessoes.buscar(url.searchParams.get('q') || '') });
  if (p === '/api/tarefas' && req.method === 'GET') return json(res, 200, { tarefas: tarefas.todas() });
  if (p === '/api/tarefas' && req.method === 'POST') { const b = await lerJson(req); return json(res, 200, { tarefa: tarefas.criar({ ...b, pasta: b.pasta && path.resolve(b.pasta.replace(/^~/, os.homedir())) }) }); }
  if (p === '/api/issues') {
    const pasta = url.searchParams.get('pasta');
    if (!pasta || !fs.existsSync(pasta)) return json(res, 400, { erro: 'escolha o projeto' });
    const saida = await rodar('gh', ['issue', 'list', '--state', 'open', '--limit', '50', '--json', 'number,title,body,url,labels,assignees'], pasta);
    if (!saida) return json(res, 400, { erro: 'não consegui listar as issues (o projeto tem remote no GitHub? o gh está logado?)' });
    const ja = new Set(tarefas.todas().map((x) => x.origem?.url).filter(Boolean));
    return json(res, 200, { issues: JSON.parse(saida).map((i) => ({ ...i, noQuadro: ja.has(i.url) })) });
  }
  const mt = p.match(/^\/api\/tarefas\/([a-f0-9]+)(?:\/([a-z]+))?$/);
  if (mt) {
    const tf = tarefas.pegar(mt[1]);
    if (!mt[2] && req.method === 'PATCH') return json(res, 200, { tarefa: tarefas.mudar(tf.id, await lerJson(req)) });
    if (!mt[2] && req.method === 'DELETE') { tarefas.apagar(tf.id); return json(res, 200, { ok: true }); }
    if (mt[2] === 'iniciar' && req.method === 'POST') return json(res, 200, { tarefa: await iniciarTarefa(tf, await lerJson(req)) });
    if (mt[2] === 'escolher' && req.method === 'POST') return json(res, 200, await escolherVersao(tf, (await lerJson(req)).conversa));
  }
  if (p === '/api/limites' && req.method === 'GET') return json(res, 200, await montarLimites(url.searchParams.has('forcar')));
  if (p === '/api/uso') return json(res, 200, { uso: await sessoes.uso({ forcar: url.searchParams.has('forcar') }) });
  if (p === '/api/vigias' && req.method === 'GET') return json(res, 200, { vigias: vigias.todas(), tipos: TIPOS_VIGIA });
  if (p === '/api/vigias' && req.method === 'POST') {
    const b = await lerJson(req);
    if (b.conversa && !b.pasta) b.pasta = sessoes.pegar(b.conversa)?.meta.pasta;
    if (b.pasta) b.pasta = path.resolve(b.pasta.replace(/^~/, os.homedir()));
    const v = await vigias.criar(b);
    anotarVigia(v, 'criado');
    return json(res, 200, { vigia: v });
  }
  const mv = p.match(/^\/api\/vigias\/([a-f0-9]+)(?:\/([a-z]+))?$/);
  if (mv) {
    const [, id, acao] = mv;
    if (!acao && req.method === 'DELETE') { vigias.cancelar(id); return json(res, 200, { ok: true }); }
    if (acao === 'pausar') { vigias.pausar(id, true); return json(res, 200, { ok: true }); }
    if (acao === 'retomar') { vigias.pausar(id, false); return json(res, 200, { ok: true }); }
    if (acao === 'checar') return json(res, 200, { vigia: await vigias.checarAgora(id) });
  }
  if (p === '/api/rede' && req.method === 'GET') { if (!soLocal(req, res)) return; return json(res, 200, { rede: rede.publico(), escutando: [...servidoresRede.keys()], tailscale: await estadoTailscale(PORTA) }); }
  if (p === '/api/rede/tailscale/instalar' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    try { instalarTailscale(); return json(res, 200, { tailscale: await estadoTailscale(PORTA) }); } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/rede/tailscale/login' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    try {
      const { url } = await loginTailscale();
      if (url) abrirNoNavegador(url);
      return json(res, 200, { url, tailscale: await estadoTailscale(PORTA) });
    } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/rede/tailscale' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    try { return json(res, 200, { tailscale: await ligarServeTailscale(PORTA, (await lerJson(req)).ligar !== false) }); } catch (e) { return json(res, 400, { erro: e.message }); }
  }
  if (p === '/api/rede' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    const b = await lerJson(req);
    rede.ativar(b.ativo);
    if (rede.cfg.ativo) await ligarRede(); else desligarRede();
    emitir(null, { k: 'rede', rede: rede.publico() });
    return json(res, 200, { rede: rede.publico(), escutando: [...servidoresRede.keys()] });
  }
  if (p === '/api/rede/parear' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    if (!rede.cfg.ativo) return json(res, 400, { erro: 'ligue o acesso pelo celular primeiro' });
    const b = await lerJson(req);
    let base;
    if (b.tailscale) {
      const ts = await estadoTailscale(PORTA);
      if (!ts.url) return json(res, 400, { erro: 'ligue o HTTPS do Tailscale primeiro' });
      base = ts.url;
    }
    return json(res, 200, await rede.parear(PORTA, b.ip, base));
  }
  const mr = p.match(/^\/api\/rede\/aparelhos\/([a-f0-9]+)$/);
  if (mr && req.method === 'DELETE') {
    if (!soLocal(req, res)) return;
    rede.revogar(mr[1]);
    emitir(null, { k: 'rede', rede: rede.publico() });
    return json(res, 200, { ok: true });
  }
  if (p === '/api/desligar' && req.method === 'POST') {
    if (!soLocal(req, res)) return;
    json(res, 200, { ok: true });
    encerrarServidor();
    return;
  }
  if (p === '/api/atualizar') {
    if (req.method === 'GET') return json(res, 200, { atualizacao: await atualizador.verificar({ forcar: url.searchParams.has('verificar') }) });
    if (!soLocal(req, res)) return;
    try {
      if (req.method === 'POST') {
        const b = await lerJson(req);
        return json(res, 200, { atualizacao: atualizador.iniciar({ quandoLivre: !!b.quandoLivre, conversa: b.conversa && sessoes.pegar(b.conversa) ? b.conversa : null, forcar: !!b.forcar }) });
      }
      if (req.method === 'DELETE') return json(res, 200, { atualizacao: atualizador.cancelar() });
    } catch (e) {
      if (e instanceof ErroAtualizacao) return json(res, e.status, { erro: e.message, ocupadas: e.ocupadas });
      throw e;
    }
  }

  const m = p.match(/^\/api\/sessoes\/([a-f0-9]+)(?:\/([a-z]+))?(?:\/([^/]+))?$/);
  if (m) {
    const s = sessoes.pegar(m[1]);
    if (!s) return json(res, 404, { erro: 'sessão não encontrada' });
    const acao = m[2];
    if (!acao && req.method === 'GET') return json(res, 200, { sessao: s.publica(), eventos: s.eventos(), pendentes: [...s.pendentes.keys()] });
    if (!acao && req.method === 'DELETE') { previews.parar(s.meta.id); s.apagar(); return json(res, 200, { ok: true }); }
    if (!acao && req.method === 'PATCH') { await s.configurar(await lerJson(req)); return json(res, 200, { sessao: s.publica() }); }
    if (acao === 'anexos' && req.method === 'POST') return json(res, 200, { anexo: await salvarAnexo(s, req) });
    if (acao === 'mensagens' && req.method === 'POST') {
      const b = await lerJson(req);
      const { conteudo, anexos } = montarConteudo(s, b.texto, b.anexos);
      if (b.voz) s.notaPendente = [s.notaPendente, NOTA_VOZ].filter(Boolean).join('\n\n');
      s.enviar({ texto: b.texto, conteudo, anexos });
      return json(res, 200, { ok: true });
    }
    if (acao === 'responder' && req.method === 'POST') { s.responder(decodeURIComponent(m[3]), await lerJson(req)); return json(res, 200, { ok: true }); }
    if (acao === 'parar' && req.method === 'POST') { await s.parar(); return json(res, 200, { ok: true }); }
    if (acao === 'contexto' && req.method === 'GET') return json(res, 200, { contexto: await s.atualizarContexto() });
    if (acao === 'diff' && req.method === 'GET') return json(res, 200, { diff: await s.diff() });
    if (acao === 'descartar' && req.method === 'POST') { await s.descartar((await lerJson(req)).caminho); return json(res, 200, { diff: await s.diff() }); }
    if (acao === 'voltar' && req.method === 'POST') { const b = await lerJson(req); return json(res, 200, { resultado: await s.voltar(decodeURIComponent(m[3] || ''), { simular: !!b.simular }) }); }
    if (acao === 'worktree' && req.method === 'DELETE') { previews.parar(s.meta.id); return json(res, 200, await s.removerWorktree()); }
    if (acao === 'preview' && req.method === 'GET') {
      const raiz = (await raizDoRepo(s.meta.worktree?.raiz || s.meta.pasta)) || s.meta.pasta;
      return json(res, 200, { preview: previews.estado(s.meta.id), salvo: previews.comandoSalvo(raiz), sugerido: sugerirComando(s.meta.pasta) });
    }
    if (acao === 'preview' && req.method === 'POST') {
      const b = await lerJson(req);
      const raiz = (await raizDoRepo(s.meta.worktree?.raiz || s.meta.pasta)) || s.meta.pasta;
      const comando = String(b.comando || previews.comandoSalvo(raiz) || sugerirComando(s.meta.pasta) || '').trim();
      const est = await previews.iniciar(s.meta.id, { pasta: s.meta.pasta, comando });
      previews.salvarComando(raiz, comando);
      s.notaPendente = `(Nota da tela: o preview desta conversa está rodando em ${est.url} (comando: ${comando}). Use essa URL para testar no navegador.)`;
      s.registrar({ k: 'aviso', texto: `▶ Preview subindo em ${est.url} (${comando.replaceAll('{porta}', String(est.porta))})` });
      return json(res, 200, { preview: est });
    }
    if (acao === 'preview' && req.method === 'DELETE') { previews.parar(s.meta.id); return json(res, 200, { ok: true }); }
    if (acao === 'compactar' && req.method === 'POST') { s.compactar('manual, pela tela'); return json(res, 200, { ok: true }); }
    if (acao === 'limite' && req.method === 'POST') {
      const b = await lerJson(req);
      if (s.meta.status !== 'limite') return json(res, 400, { erro: 'a conversa não está esperando o limite' });
      if (b.acao === 'agora') s.retomarAposLimite();
      else if (b.acao === 'cancelar') s.cancelarRetomada();
      else return json(res, 400, { erro: 'acao: agora ou cancelar' });
      return json(res, 200, { sessao: s.publica() });
    }
    if (acao === 'automerge' && req.method === 'POST') { const b = await lerJson(req); return json(res, 200, await autoMerge(s, b.metodo || 'merge')); }
  }
  return json(res, 404, { erro: 'rota não encontrada' });
}

function atender(req, res) {
  // Portão: fora do próprio PC, só com o acesso pela rede ligado e de IP privado.
  const de = origemReq(req);
  // repasse do tailscale serve: só com o acesso remoto ligado (a rede do Tailscale é só sua)
  const repasse = de === 'proxy' || (ehLocal(req.socket.remoteAddress) && !ehLocal(de));
  if (!ehLocal(de) && (!rede.cfg.ativo || !(repasse || ehPrivado(de)))) { res.writeHead(403); return res.end(); }
  rotear(req, res).catch((e) => {
    const status = e instanceof Erro400 || e instanceof ErroVigia || e instanceof ErroGit || e instanceof ErroTarefa || e instanceof ErroPreview ? 400 : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) json(res, status, { erro: e.message });
    else res.end();
  });
}
const servidor = http.createServer(atender);

// Acesso pelo celular: escuta também nos IPs da rede local (só quando ligado).
// Escutar no IP específico (e não em 0.0.0.0) não conflita com a porta já aberta em 127.0.0.1.
const servidoresRede = new Map();
async function ligarRede() {
  for (const { ip } of ipsDaRede()) {
    if (servidoresRede.has(ip)) continue;
    await new Promise((ok) => {
      const srv = http.createServer(atender);
      srv.once('error', (e) => { console.error(`rede ${ip}: ${e.message}`); ok(); });
      srv.listen(PORTA, ip, () => { servidoresRede.set(ip, srv); console.log(`acesso pela rede em http://${ip}:${PORTA}`); ok(); });
    });
  }
}
function desligarRede() {
  for (const [ip, srv] of servidoresRede) { srv.close(); srv.closeAllConnections?.(); servidoresRede.delete(ip); }
}
const rede = new Rede({ dir: APP });
if (rede.cfg.ativo) ligarRede();

// Desliga tudo (sessões, vigias, previews, portas) e sai. Usado por /api/desligar, sinais e pela atualização.
let encerrando = false;
function encerrarServidor() {
  if (encerrando) return;
  encerrando = true;
  sessoes.encerrarTodas();
  vigias.encerrar();
  previews.pararTodos();
  desligarRede();
  for (const res of clientes) res.end();
  servidor.close();
  servidor.closeAllConnections?.();
  setTimeout(() => process.exit(0), 300);
}

// Na troca de versão o antigo ainda pode estar soltando a porta: tenta de novo por alguns segundos.
escutar(servidor, PORTA, '127.0.0.1').then(() => {
  console.log(`dev-area tela ${VERSAO} em http://127.0.0.1:${PORTA} (pid ${process.pid})`);
  servidor.on('error', (e) => console.error(e.message));
  // veio de uma atualização? avisa a conversa que pediu e deixa o Claude confirmar que voltou na versão nova
  const p = atualizador.lerPendente();
  const s = p?.conversa && sessoes.pegar(p.conversa);
  if (s && p.ok) {
    const nota = `(Nota da tela: o dev-area foi atualizado de ${p.de} para ${p.para} e a tela reiniciou. Confirme em uma linha que voltou na versão ${p.para} e, se havia algo em andamento antes da atualização, continue.)`;
    s.enviar({ texto: `${p.de} → ${p.para}: a tela reiniciou e esta conversa continua daqui.`, conteudo: [{ type: 'text', text: nota }], origem: 'atualizacao' });
  } else if (s) s.registrar({ k: 'aviso', nivel: 'erro', texto: atualizador.estado().erro });
  atualizador.agendarVerificacao();
}).catch((e) => { console.error(e.message); process.exit(1); });
for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => { sessoes.encerrarTodas(); vigias.encerrar(); previews.pararTodos(); process.exit(0); });
