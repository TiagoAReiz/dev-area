'use strict';
// Lógica pura da overlay do Jorel (sem Electron): config, conexão com a tela (só 127.0.0.1), posição da janela, regras de
// visibilidade, validação do IPC, "aplicar sugestão" e o ícone da bandeja. Testada em tests/overlay-jorel.test.cjs.
// O token nunca é logado nem devolvido: só vira o valor do cookie, e só para o endereço local.
const os = require('node:os');
const path = require('node:path');

// ---- config ------------------------------------------------------------------------------------------------------
const CONFIG_PADRAO = Object.freeze({
  porta: 0, // 0 = DEV_AREA_PORTA ou 4848
  largura: 560, altura: 0, // 0 = altura da área útil do monitor menos as margens
  margem: 12,
  lado: 'direita', // direita | esquerda
  posicao: null, // { x, y, width, height } lembrada depois de "Mover janela"
  opacidade: 0.97,
  sumirSeg: 25, // 0 = não some sozinho
  indicador: 'ativo', // ativo | sempre | nunca
  pasta: '', // última pasta do projeto do Jorel
  atalhoEscuta: 'Control+Alt+J',
  atalhoMostrar: 'Control+Alt+K',
  iniciarComWindows: false,
  escutaAoAbrir: false,
});
const limitar = (n, min, max, padrao) => (Number.isFinite(Number(n)) && n !== null && n !== '' ? Math.min(max, Math.max(min, Number(n))) : padrao);
const ehRetangulo = (b) => b && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k])) && b.width >= 200 && b.height >= 150;

function lerConfig(texto) {
  let c = {};
  try { c = typeof texto === 'string' ? JSON.parse(texto || '{}') : texto || {}; } catch { c = {}; }
  if (!c || typeof c !== 'object' || Array.isArray(c)) c = {};
  const p = CONFIG_PADRAO;
  const str = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d);
  return {
    porta: Number.isInteger(c.porta) && c.porta > 0 && c.porta < 65536 ? c.porta : 0,
    largura: Math.round(limitar(c.largura, 320, 1600, p.largura)),
    altura: Math.round(limitar(c.altura, 0, 3000, p.altura)),
    margem: Math.round(limitar(c.margem, 0, 200, p.margem)),
    lado: c.lado === 'esquerda' ? 'esquerda' : 'direita',
    posicao: ehRetangulo(c.posicao) ? { x: Math.round(c.posicao.x), y: Math.round(c.posicao.y), width: Math.round(c.posicao.width), height: Math.round(c.posicao.height) } : null,
    opacidade: limitar(c.opacidade, 0.3, 1, p.opacidade),
    sumirSeg: Math.round(limitar(c.sumirSeg, 0, 3600, p.sumirSeg)),
    indicador: ['ativo', 'sempre', 'nunca'].includes(c.indicador) ? c.indicador : p.indicador,
    pasta: typeof c.pasta === 'string' ? c.pasta : '',
    atalhoEscuta: str(c.atalhoEscuta, p.atalhoEscuta),
    atalhoMostrar: str(c.atalhoMostrar, p.atalhoMostrar),
    iniciarComWindows: c.iniciarComWindows === true,
    escutaAoAbrir: c.escutaAoAbrir === true,
  };
}
const configParaPagina = (c) => ({ sumirSeg: c.sumirSeg, indicador: c.indicador, opacidade: c.opacidade });

// ---- conexão -----------------------------------------------------------------------------------------------------
function conexao({ cfg = {}, env = process.env, home = os.homedir() } = {}) {
  const daEnv = Number(env.DEV_AREA_PORTA);
  const porta = cfg.porta || (Number.isInteger(daEnv) && daEnv > 0 && daEnv < 65536 ? daEnv : 4848);
  const base = `http://127.0.0.1:${porta}`;
  const area = env.DEV_AREA_HOME || path.join(home, '.dev-area');
  return { porta, base, cookie: `devarea_${porta}`, urlOverlay: `${base}/jorel/overlay`, arquivoToken: path.join(area, 'app', 'token'), area };
}
// O mesmo cookie que /entrar?t= grava (HttpOnly, SameSite=Strict, 1 ano), posto direto na sessão do Electron: o token não
// passa por URL nem histórico.
function cookieDeAcesso(c, token, agoraSeg = Math.floor(Date.now() / 1000)) {
  if (!token) throw new Error('token vazio');
  return { url: c.base, name: c.cookie, value: token, path: '/', httpOnly: true, sameSite: 'strict', expirationDate: agoraSeg + 365 * 24 * 3600 };
}
const cabecalhoCookie = (c, token) => `${c.cookie}=${token}`;
function mesmaOrigem(url, base) {
  try { return new URL(url).origin === new URL(base).origin; } catch { return false; }
}
// Nada sai do localhost: só a origem da tela (http e o WebSocket do mesmo host:porta) e esquemas internos.
function requisicaoPermitida(url, base) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (['data:', 'blob:', 'devtools:', 'chrome-extension:'].includes(u.protocol)) return true;
  const b = new URL(base);
  if (u.protocol === 'ws:') return u.host === b.host;
  return u.origin === b.origin;
}

// ---- posição -----------------------------------------------------------------------------------------------------
// Padrão: encostada no lado escolhido do monitor ativo, altura grande. workArea = { x, y, width, height } da área útil.
function posicaoPadrao(area, cfg = CONFIG_PADRAO) {
  const m = cfg.margem ?? CONFIG_PADRAO.margem;
  const width = Math.min(cfg.largura || CONFIG_PADRAO.largura, area.width - 2 * m);
  const height = cfg.altura ? Math.min(cfg.altura, area.height - 2 * m) : area.height - 2 * m;
  const x = cfg.lado === 'esquerda' ? area.x + m : area.x + area.width - width - m;
  return { x: Math.round(x), y: Math.round(area.y + m), width: Math.round(width), height: Math.round(height) };
}
function intersecao(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
// A posição lembrada só vale se ainda cai (pelo menos metade) em algum monitor; senão volta ao padrão no monitor ativo.
function escolherPosicao(cfg, areaAtiva, areas = [areaAtiva]) {
  const p = cfg.posicao;
  if (ehRetangulo(p) && areas.some((a) => intersecao(p, a) >= 0.5 * p.width * p.height)) return { ...p };
  return posicaoPadrao(areaAtiva, cfg);
}

// ---- visibilidade da janela --------------------------------------------------------------------------------------
// paginaQuer: a página tem algo para mostrar (cartão ou indicador); ocultoPeloUsuario: Ctrl+Alt+K/bandeja escondeu.
function janelaDeveAparecer({ online, paginaQuer, ocultoPeloUsuario, mover }) {
  if (!online) return false;
  if (mover) return true;
  return !!paginaQuer && !ocultoPeloUsuario;
}
// Conteúdo novo (o cartão passou de fechado para aberto) desfaz o "ocultar" do usuário: ele quer ver o que o Jorel mostrou.
const ocultoDepoisDoConteudo = (oculto, conteudoAntes, conteudoAgora) => (!conteudoAntes && conteudoAgora ? false : oculto);
// O cursor (coordenadas de tela, DIP) está sobre alguma área interativa? areas = retângulos da página (coordenadas do cliente).
function cursorSobreAreas(ponto, janela, areas) {
  if (!ponto || !janela || !Array.isArray(areas)) return false;
  const x = ponto.x - janela.x; const y = ponto.y - janela.y;
  if (x < 0 || y < 0 || x >= janela.width || y >= janela.height) return false;
  return areas.some((a) => x >= a.x && x < a.x + a.width && y >= a.y && y < a.y + a.height);
}
function validarAreas(areas) {
  if (!Array.isArray(areas)) return [];
  return areas.slice(0, 20).filter((a) => a && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(a[k])) && a.width > 0 && a.height > 0)
    .map((a) => ({ x: a.x, y: a.y, width: a.width, height: a.height }));
}
// click-through: só capta o mouse sobre o conteúdo (ou enquanto move a janela)
const ignorarMouse = ({ mouseDentro, mover }) => !(mouseDentro || mover);

// ---- IPC --------------------------------------------------------------------------------------------------------
const MAX_TEXTO = 400000;
function texto(v, nome, { max = MAX_TEXTO, vazio = true } = {}) {
  if (typeof v !== 'string') throw new Error(`${nome}: precisa ser texto`);
  if (v.length > max) throw new Error(`${nome}: grande demais`);
  if (!vazio && !v.trim()) throw new Error(`${nome}: vazio`);
  return v;
}
const linhaValida = (v) => (Number.isInteger(v) && v >= 1 && v < 10_000_000 ? v : 1);
function validarAplicar(a) {
  if (!a || typeof a !== 'object') throw new Error('pedido inválido');
  return { arquivo: texto(a.arquivo, 'arquivo', { max: 1000, vazio: false }), linha: linhaValida(a.linha), antes: texto(a.antes, 'antes', { vazio: false }), depois: texto(a.depois, 'depois') };
}
function validarAbrir(a) {
  if (!a || typeof a !== 'object') throw new Error('pedido inválido');
  return { arquivo: texto(a.arquivo, 'arquivo', { max: 1000, vazio: false }), linha: linhaValida(a.linha) };
}
function validarEstado(e) {
  const o = e && typeof e === 'object' ? e : {};
  const b = (k) => o[k] === true;
  return { jorel: b('jorel'), conversa: b('conversa'), ouvindo: b('ouvindo'), falando: b('falando'), conteudo: b('conteudo'), conectado: b('conectado'),
    pasta: typeof o.pasta === 'string' ? o.pasta.slice(0, 1000) : '', indicador: ['ouvindo', 'pensando', 'falando', 'ocioso'].includes(o.indicador) ? o.indicador : 'ocioso' };
}

// ---- aplicar sugestão --------------------------------------------------------------------------------------------
// Resolve o arquivo do trecho dentro da pasta do projeto do Jorel; fora dela (ou sem pasta) devolve null.
function resolverArquivo(arquivo, pasta) {
  if (!arquivo || !pasta) return null;
  const raiz = path.resolve(pasta);
  const abs = path.isAbsolute(arquivo) ? path.resolve(arquivo) : path.resolve(raiz, arquivo);
  const rel = path.relative(raiz, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return abs;
}
const semCR = (l) => String(l).replace(/\r$/, '');
// Acha o trecho "antes" no arquivo (linhas inteiras, ignorando espaço no fim e CRLF). Várias ocorrências: a mais perto de
// `linhaDica`. -> { ini, fim } (0-based, inclusive) ou null.
function localizarTrecho(textoArquivo, antes, linhaDica = 1) {
  const linhas = String(textoArquivo).split('\n').map((l) => semCR(l).trimEnd());
  const alvo = String(antes).replace(/\n+$/, '').split('\n').map((l) => semCR(l).trimEnd());
  if (!alvo.length || (alvo.length === 1 && alvo[0] === '')) return null;
  let melhor = null;
  for (let i = 0; i + alvo.length <= linhas.length; i++) {
    let ok = true;
    for (let j = 0; j < alvo.length; j++) if (linhas[i + j] !== alvo[j]) { ok = false; break; }
    if (ok && (!melhor || Math.abs(i + 1 - linhaDica) < Math.abs(melhor.ini + 1 - linhaDica))) melhor = { ini: i, fim: i + alvo.length - 1 };
  }
  return melhor;
}
// Texto novo do arquivo com "antes" trocado por "depois" (mantém CRLF se o arquivo usa). null se não achou o trecho.
function aplicarSugestao(textoArquivo, antes, depois, linhaDica = 1) {
  const onde = localizarTrecho(textoArquivo, antes, linhaDica);
  if (!onde) return null;
  const crlf = /\r\n/.test(textoArquivo);
  const linhas = String(textoArquivo).split('\n').map(semCR);
  const novas = String(depois).replace(/\r/g, '').replace(/\n$/, '').split('\n');
  linhas.splice(onde.ini, onde.fim - onde.ini + 1, ...novas);
  return { texto: linhas.join(crlf ? '\r\n' : '\n'), linha: onde.ini + 1 };
}

// ---- bandeja -----------------------------------------------------------------------------------------------------
// Situação da bandeja: o que o rótulo e o ícone dizem (o microfone ligado tem que ficar óbvio).
function situacaoDaBandeja({ online, jorel, conversa, ouvindo, falando, mudo }) {
  if (!online) return { icone: 'offline', texto: 'Servidor da tela fora do ar (tentando de novo…)' };
  if (!jorel) return { icone: 'ocioso', texto: 'Jorel fora da conversa (Trocar pasta do projeto… chama ele)' };
  const mic = conversa ? '🎙 Microfone LIGADO' : 'Microfone desligado';
  const extra = falando ? ' · falando' : ouvindo ? ' · ouvindo' : '';
  return { icone: conversa ? 'microfone' : 'ocioso', texto: `${mic}${extra}${mudo ? ' · mudo' : ''}` };
}
const CORES = { offline: [120, 110, 116], ocioso: [255, 138, 118], microfone: [143, 217, 176] };
// Bitmap BGRA (nativeImage.createFromBitmap) de um ponto redondo com anel: sem arquivo de ícone nem dependência.
function bitmapIcone(tipo = 'ocioso', tam = 32) {
  const [r, g, b] = CORES[tipo] || CORES.ocioso;
  const buf = Buffer.alloc(tam * tam * 4);
  const c = (tam - 1) / 2; const raio = tam / 2 - 0.5;
  for (let y = 0; y < tam; y++) {
    for (let x = 0; x < tam; x++) {
      const d = Math.hypot(x - c, y - c);
      let a = 0; let cor = [r, g, b];
      if (d <= raio * 0.55) a = 255; // miolo
      else if (d >= raio * 0.75 && d <= raio) { a = tipo === 'microfone' ? 255 : 150; cor = tipo === 'microfone' ? [255, 138, 118] : [r, g, b]; } // anel
      else if (d < raio * 0.75) { a = 70; cor = [40, 28, 44]; }
      const i = (y * tam + x) * 4;
      buf[i] = cor[2]; buf[i + 1] = cor[1]; buf[i + 2] = cor[0]; buf[i + 3] = a;
    }
  }
  return buf;
}

module.exports = {
  CONFIG_PADRAO, lerConfig, configParaPagina, conexao, cookieDeAcesso, cabecalhoCookie, mesmaOrigem, requisicaoPermitida,
  posicaoPadrao, escolherPosicao, janelaDeveAparecer, ocultoDepoisDoConteudo, ignorarMouse, cursorSobreAreas, validarAreas,
  validarAplicar, validarAbrir, validarEstado, resolverArquivo, localizarTrecho, aplicarSugestao, situacaoDaBandeja, bitmapIcone,
};
