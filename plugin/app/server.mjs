// Servidor local da tela do dev-area (custom server do Next). Só escuta em 127.0.0.1 e exige o cookie de acesso.
// Uso: node server.mjs   (normalmente iniciado pelo abrir.mjs)
// As instâncias (sessões, vigias, tarefas...) vivem no núcleo (nucleo.mjs), compartilhado via globalThis.__devarea.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { iniciarNucleo } from './nucleo.mjs';
import { escutar } from './atualizar.mjs';
import { cabecalhosDoPainelJorel } from './jorel.mjs';

// Chaves de provedores ficam fora da pasta versionada, em ~/.dev-area/.env.
// O Node carrega o arquivo antes de atender qualquer rota da tela.
if (typeof process.loadEnvFile === 'function') {
  try { process.loadEnvFile(path.join(process.env.DEV_AREA_HOME || path.join(os.homedir(), '.dev-area'), '.env')); } catch { /* arquivo opcional */ }
}

const N = iniciarNucleo();
const { AQUI, PORTA, VERSAO, COOKIE, TOKEN, APP, TIPOS, sessoes, rede, atualizador,
  emitir, ligarRede, ehLocal, ehPrivado, origemReq, ehLocalReq, autorizado, nomeDoAparelho } = N;

// ---- utilitários HTTP -------------------------------------------------------
function json(res, status, corpo) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(corpo));
}
function servirArquivo(res, arq, extra = {}) {
  fs.stat(arq, (e, st) => {
    if (e || !st.isFile()) { res.writeHead(404); return res.end('não encontrado'); }
    res.writeHead(200, { 'content-type': TIPOS[path.extname(arq).toLowerCase()] || 'application/octet-stream',
      'content-length': st.size, 'cache-control': 'no-store', ...extra });
    fs.createReadStream(arq).pipe(res);
  });
}
const dentro = (raiz, alvo) => { const r = path.relative(raiz, alvo); return r && !r.startsWith('..') && !path.isAbsolute(r); };

// ---- Next (tela nova) ---------------------------------------------------------
// Produção: tela-dist (standalone empacotado por `npm run build:tela`). Dev: DEV_AREA_TELA_DEV=1 usa `next dev` em tela/.
const DEV = process.env.DEV_AREA_TELA_DEV === '1';
const TELA_DIST = path.join(AQUI, 'tela-dist');
const TELA = path.join(AQUI, 'tela');
let handleNext;
let upgradeNext = null;
async function prepararNext() {
  let conf;
  if (!DEV) {
    const arqConf = path.join(TELA_DIST, '.next', 'required-server-files.json');
    if (!fs.existsSync(arqConf)) {
      throw new Error('a tela nova não foi construída (tela-dist ausente): rode npm run build:tela em plugin/app');
    }
    conf = JSON.parse(fs.readFileSync(arqConf, 'utf8')).config;
    process.env.__NEXT_PRIVATE_STANDALONE_CONFIG = JSON.stringify(conf);
    process.env.NODE_ENV = 'production';
  }
  const dir = DEV ? TELA : TELA_DIST;
  const next = createRequire(path.join(dir, 'x.js'))('next');
  const app = next({ dev: DEV, dir, conf, hostname: '127.0.0.1', port: PORTA });
  await app.prepare();
  handleNext = app.getRequestHandler();
  if (DEV) upgradeNext = app.getUpgradeHandler();
}

// ---- tela antiga (web/) em /antiga/ -------------------------------------------
const WEB = path.join(AQUI, 'web');
function servirAntiga(req, res, p) {
  if (req.method !== 'GET') { res.writeHead(404); return res.end(); }
  if (p === '/antiga') { res.writeHead(302, { location: '/antiga/' }); return res.end(); }
  const rel = decodeURIComponent(p.slice('/antiga/'.length)) || 'index.html';
  const arq = path.join(WEB, rel);
  if (!dentro(WEB, arq)) { res.writeHead(404); return res.end(); }
  if (arq === path.join(WEB, 'index.html')) {
    // o index.html usa caminhos absolutos (/estilo.css, /app.js): aponta para /antiga/
    return fs.readFile(arq, 'utf8', (e, html) => {
      if (e) { res.writeHead(404); return res.end('não encontrado'); }
      res.writeHead(200, { 'content-type': TIPOS['.html'], 'cache-control': 'no-store' });
      res.end(html.replace(/(href|src)="\/([\w.-]+\.(?:css|js))"/g, '$1="/antiga/$2"'));
    });
  }
  return servirArquivo(res, arq);
}

// ---- roteamento ---------------------------------------------------------------
const PWA_PUBLICOS = new Set(['/manifest.webmanifest', '/sw.js', '/taylor-192.png', '/taylor-512.png', '/taylor.svg',
  '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png']);
// Ícones de antes do nome Taylor (PWA e notificações já instalados): redirecionam para os novos, também sem cookie.
const ICONES_ANTIGOS = { '/jarvis-192.png': '/taylor-192.png', '/jarvis-512.png': '/taylor-512.png' };
// Sem acesso: o app da Tela de Início do iPhone pode ter cookies separados do Safari; o campo só leva o código
// de pareamento (o mesmo do QR, uso único) para /parear, que é quem valida.
const PAGINA_SEM_ACESSO = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<div style="font-family:sans-serif;padding:20px;max-width:480px">
<p>Abra a tela pelo atalho do dev-area (ou peça ao Claude: "abre a tela do dev-area").</p>
<p>No celular: gere um código no computador (dev-area → Celular) e cole o link aqui.</p>
<form onsubmit="var m=(this.c.value.match(/[0-9a-f]{32}/i)||[])[0];if(m)location.href='/parear?c='+m;return false">
<input name="c" placeholder="link ou código de pareamento" autocomplete="off" style="width:100%;font-size:16px;padding:8px;box-sizing:border-box">
<button style="margin-top:8px;font-size:16px;padding:8px 16px">Parear</button></form></div>`;
function rotear(req, res) {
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
  // PWA (Adicionar à Tela de Início): o iOS busca o manifest e os ícones sem o cookie de acesso. Só estes arquivos
  // estáticos ficam sem cookie (nome, cores, ícone e o caminho /taylor; nenhum dado). O portão de IP do atender() continua valendo.
  if (req.method === 'GET' && Object.hasOwn(ICONES_ANTIGOS, p)) {
    res.writeHead(301, { location: ICONES_ANTIGOS[p], 'cache-control': 'public, max-age=86400' });
    return res.end();
  }
  if (req.method === 'GET' && PWA_PUBLICOS.has(p)) {
    for (const h of Object.keys(req.headers)) if (h.startsWith('x-devarea-')) delete req.headers[h];
    return handleNext(req, res);
  }
  if (!autorizado(req)) {
    if (p.startsWith('/api/')) return json(res, 401, { erro: 'sem acesso: reabra a tela pelo atalho dev-area' });
    res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(PAGINA_SEM_ACESSO);
  }

  if (p === '/antiga' || p.startsWith('/antiga/')) return servirAntiga(req, res, p);
  if (req.method === 'GET' && p.startsWith('/anexos/')) {
    const raiz = path.join(APP, 'anexos');
    const arq = path.join(raiz, ...p.split('/').slice(2).map(decodeURIComponent));
    if (!dentro(raiz, arq)) { res.writeHead(404); return res.end(); }
    return servirArquivo(res, arq);
  }

  if (p === '/jorel/painel') for (const [k, v] of Object.entries(cabecalhosDoPainelJorel(req.headers.host))) res.setHeader(k, v);
  // o resto é do Next; o contexto da requisição vai em cabeçalhos internos (nunca os do cliente)
  for (const h of Object.keys(req.headers)) if (h.startsWith('x-devarea-')) delete req.headers[h];
  req.headers['x-devarea-local'] = ehLocalReq(req) ? '1' : '0';
  req.headers['x-devarea-origem'] = origemReq(req);
  return handleNext(req, res);
}

function atender(req, res) {
  // Portão: fora do próprio PC, só com o acesso pela rede ligado e de IP privado.
  const de = origemReq(req);
  // repasse do tailscale serve: só com o acesso remoto ligado (a rede do Tailscale é só sua)
  const repasse = de === 'proxy' || (ehLocal(req.socket.remoteAddress) && !ehLocal(de));
  if (!ehLocal(de) && (!rede.cfg.ativo || !(repasse || ehPrivado(de)))) { res.writeHead(403); return res.end(); }
  Promise.resolve().then(() => rotear(req, res)).catch((e) => {
    const status = N.statusDoErro(e);
    if (status === 500) console.error(e);
    if (!res.headersSent) json(res, status, { erro: e.message });
    else res.end();
  });
}
try { await prepararNext(); } catch (e) { console.error(e.message); process.exit(1); }
const servidor = http.createServer(atender);
if (upgradeNext) servidor.on('upgrade', (req, socket, head) => { if (autorizado(req)) upgradeNext(req, socket, head); else socket.destroy(); });
N.registrarServidor(servidor);
if (rede.cfg.ativo) ligarRede();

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
for (const sinal of ['SIGINT', 'SIGTERM']) process.on(sinal, () => N.encerrar());
