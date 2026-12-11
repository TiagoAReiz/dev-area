'use strict';
// Overlay do Jorel: janela transparente, sem moldura, sempre por cima e sem roubar o foco, que mostra /jorel/overlay da tela do
// dev-area (só 127.0.0.1). Click-through fora do conteúdo, bandeja com o estado do microfone, atalhos globais.
// A lógica pura está em lib/nucleo.cjs (tests/overlay-jorel.test.cjs). O token só vira cookie; nunca é logado.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, session, screen, nativeImage, dialog, clipboard, shell } = require('electron');
const N = require('./lib/nucleo.cjs');

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.setAppUserModelId('dev-area.overlay-jorel');

// pasta de dados separada por porta: o teste numa porta isolada não mexe na config real
const PASTA = path.join(app.getPath('appData'), 'overlay-jorel');
const PORTA_ENV = Number(process.env.DEV_AREA_PORTA) || 4848;
const arqConfig = () => path.join(PASTA, PORTA_ENV === 4848 ? 'config.json' : `config-${PORTA_ENV}.json`); // teste em outra porta não mexe na real
let cfg = N.lerConfig((() => { try { return fs.readFileSync(arqConfig(), 'utf8'); } catch { return '{}'; } })());
if (process.env.OVERLAY_JOREL_CONFIG) cfg = N.lerConfig({ ...cfg, ...JSON.parse(process.env.OVERLAY_JOREL_CONFIG) }); // teste
const conn = N.conexao({ cfg });
app.setPath('userData', path.join(PASTA, `perfil-${conn.porta}`));
fs.mkdirSync(PASTA, { recursive: true });
const log = (...a) => { try { fs.appendFileSync(path.join(PASTA, `overlay-${conn.porta}.log`), `${new Date().toISOString()} ${a.join(' ')}\n`); } catch { /* sem log */ } };
function salvarConfig() { try { fs.writeFileSync(arqConfig(), `${JSON.stringify(cfg, null, 2)}\n`); } catch (e) { log('config:', e.message); } }

const st = { online: false, pid: null, carregado: false, paginaQuer: false, ocultoUsuario: false, mover: false, mouseDentro: false, mudo: false, fixado: false,
  pagina: N.validarEstado({}), areas: [] };
let win = null; let tray = null; let ses = null;

const lerToken = () => { const t = fs.readFileSync(conn.arquivoToken, 'utf8').trim(); if (!t) throw new Error('token vazio'); return t; };
async function apiTela(metodo, caminho, corpo) {
  const r = await fetch(conn.base + caminho, {
    method: metodo, signal: AbortSignal.timeout(8000),
    headers: { cookie: N.cabecalhoCookie(conn, lerToken()), ...(corpo ? { 'content-type': 'application/json' } : {}) },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `erro ${r.status}`);
  return j;
}
const comando = (cmd, valor) => { if (win && !win.isDestroyed()) win.webContents.send('ov:comando', { cmd, valor }); };

// ---- janela --------------------------------------------------------------------------------------------------------
function areaAtiva() { return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; }
function posicionar() { win.setBounds(N.escolherPosicao(cfg, areaAtiva(), screen.getAllDisplays().map((d) => d.workArea))); }
function criarJanela() {
  win = new BrowserWindow({
    ...N.escolherPosicao(cfg, areaAtiva(), screen.getAllDisplays().map((d) => d.workArea)),
    show: false, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, thickFrame: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, resizable: false, movable: true,
    minimizable: false, maximizable: false, fullscreenable: false, title: 'Jorel',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, session: ses,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', spellcheck: false, webviewTag: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  win.setOpacity(cfg.opacidade);
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('page-title-updated', (e) => e.preventDefault()); // a janela se chama Jorel, não dev-area
  const barrar = (e, url) => { if (!N.mesmaOrigem(url, conn.base)) { e.preventDefault(); log('navegação bloqueada'); } };
  wc.on('will-navigate', barrar);
  wc.on('will-redirect', barrar);
  wc.on('did-finish-load', () => { st.carregado = true; comando('config', N.configParaPagina(cfg)); if (cfg.escutaAoAbrir) setTimeout(() => ligarEscuta(true), 2500); });
  wc.on('did-fail-load', (_e, cod, desc) => { st.carregado = false; log('falhou carregar', cod, desc); });
  wc.on('render-process-gone', (_e, d) => { st.carregado = false; log('render caiu', d.reason); });
  win.on('moved', () => { if (st.mover) cfg.posicao = win.getBounds(); });
  win.on('resized', () => { if (st.mover) cfg.posicao = win.getBounds(); });
  if (process.env.OVERLAY_JOREL_DEVTOOLS === '1') wc.openDevTools({ mode: 'detach', activate: false });
}
function aplicarVisibilidade() {
  if (!win || win.isDestroyed()) return;
  const quer = N.janelaDeveAparecer({ online: st.online && st.carregado, paginaQuer: st.paginaQuer, ocultoPeloUsuario: st.ocultoUsuario, mover: st.mover });
  if (quer && !win.isVisible()) {
    if (!cfg.posicao) posicionar(); // sem posição lembrada: aparece no monitor onde está o mouse
    win.showInactive(); // aparece sem tirar o foco do que você está fazendo
    win.setAlwaysOnTop(true, 'screen-saver');
    log('janela: aparece');
    capturar();
  } else if (!quer && win.isVisible()) { win.hide(); log('janela: some'); }
  aplicarMouse();
}
// Click-through: a página informa os retângulos interativos e aqui se confere o cursor a cada 50 ms. (O `forward` do
// setIgnoreMouseEvents não entrega mousemove numa janela focusable:false no Windows, então não dá para depender do mouseenter.)
function vigiarCursor() {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  const dentro = N.cursorSobreAreas(screen.getCursorScreenPoint(), win.getBounds(), st.areas);
  if (dentro === st.mouseDentro) return;
  st.mouseDentro = dentro;
  comando('mouse', dentro); // a página não some com o mouse em cima
  aplicarMouse();
}
let ignorando = true;
function aplicarMouse() {
  if (!win || win.isDestroyed()) return;
  const ignorar = N.ignorarMouse({ mouseDentro: st.mouseDentro, mover: st.mover });
  if (ignorar !== ignorando) log(ignorar ? 'mouse: atravessa (click-through)' : 'mouse: capta (sobre o conteúdo)');
  ignorando = ignorar;
  win.setIgnoreMouseEvents(ignorar, { forward: true });
}
// teste: OVERLAY_JOREL_CAPTURA=<pasta> grava um PNG da janela sempre que ela aparece ou o conteúdo muda
let nCaptura = 0;
function capturar() {
  const dir = process.env.OVERLAY_JOREL_CAPTURA;
  if (!dir || !win) return;
  setTimeout(() => win.webContents.capturePage().then((img) => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `overlay-${++nCaptura}.png`), img.toPNG());
    log('captura', nCaptura, `foco=${win.isFocused()}`, `visivel=${win.isVisible()}`);
  }).catch(() => {}), 900);
}
function alternarJanela() {
  if (win?.isVisible()) { st.ocultoUsuario = true; comando('dispensar'); } else { st.ocultoUsuario = false; comando('mostrar'); }
  aplicarVisibilidade();
}
function alternarMover(ligar) {
  st.mover = ligar;
  win.setFocusable(ligar); win.setResizable(ligar);
  comando('mover', ligar);
  if (!ligar) { cfg.posicao = win.getBounds(); salvarConfig(); }
  aplicarVisibilidade(); atualizarBandeja();
}

// ---- servidor da tela ----------------------------------------------------------------------------------------------
async function verificarServidor() {
  let saude = null;
  try { const r = await fetch(`${conn.base}/api/saude`, { signal: AbortSignal.timeout(1500) }); saude = r.ok ? await r.json() : null; } catch { saude = null; }
  const antes = st.online;
  st.online = !!saude?.ok;
  if (st.online && (saude.pid !== st.pid || !st.carregado)) {
    st.pid = saude.pid;
    try {
      await ses.cookies.set(N.cookieDeAcesso(conn, lerToken()));
      await win.loadURL(conn.urlOverlay);
      log('overlay carregada', `pid ${saude.pid}`);
    } catch (e) { st.carregado = false; log('não carregou:', e.message.replace(/[0-9a-f]{24,}/gi, '…')); }
  }
  if (antes !== st.online) { log(st.online ? 'servidor no ar' : 'servidor fora do ar'); atualizarBandeja(); aplicarVisibilidade(); }
}

// ---- Jorel: escuta, pasta ----------------------------------------------------------------------------------------
async function jorelAtual() { const j = await apiTela('GET', '/api/jorel'); return { jorel: j.jorel, principal: j.principal }; }
async function chamarJorel(pasta) {
  const { principal } = await jorelAtual();
  if (!principal) throw new Error('não há conversa principal (Taylor) para chamar o Jorel: abra a tela do dev-area uma vez');
  const r = await apiTela('POST', '/api/jorel', { acao: 'chamar', de: principal, pasta });
  cfg.pasta = pasta; salvarConfig();
  return r.jorel;
}
async function ligarEscuta(ligar) {
  if (!st.online) return avisar('O servidor da tela está fora do ar.');
  const querLigar = ligar === undefined ? !st.pagina.conversa : ligar;
  if (querLigar && !st.pagina.jorel) {
    let pasta = cfg.pasta;
    if (!pasta) pasta = await escolherPasta();
    if (!pasta) return;
    try { await chamarJorel(pasta); } catch (e) { return avisar(e.message); }
    setTimeout(() => comando('escuta', true), 2500); // a página carrega a sessão nova antes
    return;
  }
  comando('escuta', querLigar);
}
async function escolherPasta() {
  const r = await dialog.showOpenDialog({ title: 'Pasta do projeto do Jorel', defaultPath: cfg.pasta || undefined, properties: ['openDirectory'] });
  return r.canceled ? '' : r.filePaths[0] || '';
}
async function trocarPasta() {
  const pasta = await escolherPasta();
  if (!pasta) return;
  try { await chamarJorel(pasta); } catch (e) { avisar(e.message); }
}
function avisar(msg) { dialog.showMessageBox({ type: 'info', title: 'Jorel', message: String(msg) }).catch(() => {}); }
function abrirTela() {
  const stub = path.join(conn.area, 'abrir.mjs'); // lançador estável do dev-area (abre a tela numa janela do Chrome)
  if (fs.existsSync(stub) && conn.porta === 4848) {
    spawn(process.execPath, [stub], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else shell.openExternal(`${conn.base}/taylor`); // fora da porta padrão (teste) ou sem o lançador
}
function iniciarComWindows(v) {
  cfg.iniciarComWindows = v; salvarConfig();
  app.setLoginItemSettings(app.isPackaged ? { openAtLogin: v } : { openAtLogin: v, path: process.execPath, args: [app.getAppPath()] });
}

// ---- bandeja -------------------------------------------------------------------------------------------------------
const icones = {};
function icone(tipo) { return (icones[tipo] ||= nativeImage.createFromBitmap(N.bitmapIcone(tipo, 32), { width: 32, height: 32, scaleFactor: 2 })); }
function atualizarBandeja() {
  if (!tray) return;
  const s = N.situacaoDaBandeja({ online: st.online, jorel: st.pagina.jorel, conversa: st.pagina.conversa, ouvindo: st.pagina.ouvindo, falando: st.pagina.falando, mudo: st.mudo });
  tray.setImage(icone(s.icone));
  tray.setToolTip(`Jorel — ${s.texto}`);
  const pasta = st.pagina.pasta ? path.basename(st.pagina.pasta) : '';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: s.texto, enabled: false },
    ...(pasta ? [{ label: `Projeto: ${pasta}`, enabled: false }] : []),
    { type: 'separator' },
    { label: 'Escuta (microfone)', type: 'checkbox', checked: st.pagina.conversa, accelerator: cfg.atalhoEscuta, enabled: st.online, click: () => ligarEscuta() },
    { label: 'Mudo (Jorel não fala)', type: 'checkbox', checked: st.mudo, click: (i) => { st.mudo = i.checked; win.webContents.setAudioMuted(st.mudo); if (st.mudo) comando('calar'); atualizarBandeja(); } },
    { label: win?.isVisible() ? 'Ocultar' : 'Mostrar', accelerator: cfg.atalhoMostrar, click: alternarJanela },
    { label: 'Fixar o cartão (não some sozinho)', type: 'checkbox', checked: st.fixado, click: (i) => { st.fixado = i.checked; st.ocultoUsuario = false; comando('fixar', st.fixado); } },
    { type: 'separator' },
    { label: 'Mover janela (arrastar)', type: 'checkbox', checked: st.mover, click: (i) => alternarMover(i.checked) },
    { label: 'Lado', submenu: ['direita', 'esquerda'].map((l) => ({ label: l, type: 'radio', checked: !cfg.posicao && cfg.lado === l,
      click: () => { cfg.lado = l; cfg.posicao = null; salvarConfig(); posicionar(); } })) },
    { label: 'Trocar pasta do projeto…', enabled: st.online, click: trocarPasta },
    { label: 'Abrir a tela da Taylor', click: abrirTela },
    { type: 'separator' },
    { label: 'Iniciar com o Windows', type: 'checkbox', checked: cfg.iniciarComWindows, click: (i) => iniciarComWindows(i.checked) },
    { label: 'Abrir pasta de configuração', click: () => shell.openPath(PASTA) },
    { label: 'Sair', click: () => app.quit() },
  ]));
}

// ---- IPC (só da página local) --------------------------------------------------------------------------------------
function daPagina(e) {
  const ok = e.sender === win?.webContents && N.mesmaOrigem(e.senderFrame?.url || '', conn.base);
  if (!ok) log('IPC recusado: origem', (e.senderFrame?.url || '?').replace(/\?.*/, ''));
  return ok;
}
function registrarIpc() {
  ipcMain.on('ov:areas', (e, areas) => { if (!daPagina(e)) return; st.areas = N.validarAreas(areas); });
  ipcMain.on('ov:visibilidade', (e, v) => { if (!daPagina(e)) return; st.paginaQuer = v === true; aplicarVisibilidade(); atualizarBandeja(); });
  ipcMain.on('ov:estado', (e, bruto) => {
    if (!daPagina(e)) return;
    const novo = N.validarEstado(bruto);
    st.ocultoUsuario = N.ocultoDepoisDoConteudo(st.ocultoUsuario, st.pagina.conteudo, novo.conteudo);
    if (novo.conteudo && !st.pagina.conteudo) capturar();
    if (novo.pasta) cfg.pasta !== novo.pasta && ((cfg.pasta = novo.pasta), salvarConfig());
    const mudouBandeja = ['jorel', 'conversa', 'ouvindo', 'falando', 'pasta'].some((k) => st.pagina[k] !== novo[k]);
    if (novo.conversa !== st.pagina.conversa) log(novo.conversa ? 'escuta: LIGADA (microfone)' : 'escuta: desligada');
    st.pagina = novo;
    if (mudouBandeja) atualizarBandeja();
    aplicarVisibilidade();
  });
  ipcMain.handle('ov:config', (e) => (daPagina(e) ? N.configParaPagina(cfg) : {}));
  ipcMain.handle('ov:copiar', (e, texto) => {
    if (!daPagina(e) || typeof texto !== 'string' || texto.length > 1_000_000) return { ok: false, erro: 'não deu para copiar' };
    clipboard.writeText(texto);
    return { ok: true };
  });
  ipcMain.handle('ov:abrir', async (e, bruto) => {
    if (!daPagina(e)) return { ok: false, erro: 'origem inválida' };
    try {
      const a = N.validarAbrir(bruto);
      const { jorel } = await jorelAtual();
      if (!jorel) throw new Error('o Jorel não está na conversa');
      await apiTela('POST', '/api/vscode', { sessao: jorel.id, arquivo: a.arquivo, linha: a.linha }); // a tela confere a pasta e chama "code -g"
      return { ok: true };
    } catch (x) { return { ok: false, erro: x.message }; }
  });
  ipcMain.handle('ov:aplicar', async (e, bruto) => {
    if (!daPagina(e)) return { ok: false, erro: 'origem inválida' };
    try {
      const a = N.validarAplicar(bruto);
      const { jorel } = await jorelAtual();
      if (!jorel?.pasta) throw new Error('o Jorel não está na conversa');
      const arq = N.resolverArquivo(a.arquivo, jorel.pasta);
      if (!arq) throw new Error(`${a.arquivo} fica fora da pasta do projeto do Jorel: não aplico`);
      const atual = fs.readFileSync(arq, 'utf8');
      const novo = N.aplicarSugestao(atual, a.antes, a.depois, a.linha);
      if (!novo) throw new Error(`não achei o trecho "antes" em ${a.arquivo} (o arquivo mudou?)`);
      const resumo = (s) => { const l = s.split('\n'); return l.slice(0, 12).join('\n') + (l.length > 12 ? `\n… (+${l.length - 12} linhas)` : ''); };
      const { response } = await dialog.showMessageBox({
        type: 'question', title: 'Aplicar sugestão do Jorel', buttons: ['Aplicar', 'Cancelar'], defaultId: 1, cancelId: 1, noLink: true,
        message: `Trocar o trecho em ${path.relative(jorel.pasta, arq)}:${novo.linha}?`,
        detail: `Sai:\n${resumo(a.antes)}\n\nEntra:\n${resumo(a.depois)}`,
      });
      if (response !== 0) return { ok: false, cancelado: true };
      fs.writeFileSync(arq, novo.texto);
      log('sugestão aplicada', path.basename(arq));
      return { ok: true };
    } catch (x) { return { ok: false, erro: x.message }; }
  });
}

// ---- segurança da sessão -------------------------------------------------------------------------------------------
function blindarSessao() {
  ses = session.fromPartition(`persist:overlay-jorel-${conn.porta}`);
  const local = (u) => N.mesmaOrigem(u || '', conn.base);
  ses.setPermissionRequestHandler((_wc, perm, cb, d) => {
    if (perm === 'media') return cb(local(d.requestingUrl) && (d.mediaTypes || []).every((t) => t === 'audio'));
    cb(perm === 'clipboard-sanitized-write' && local(d.requestingUrl));
  });
  ses.setPermissionCheckHandler((_wc, perm, origem) => ['media', 'clipboard-sanitized-write'].includes(perm) && local(origem));
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => cb({ cancel: !N.requisicaoPermitida(d.url, conn.base) }));
}
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-attach-webview', (e) => e.preventDefault());
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
});

// ---- ciclo de vida -------------------------------------------------------------------------------------------------
app.on('second-instance', () => { st.ocultoUsuario = false; comando('mostrar'); aplicarVisibilidade(); });
app.on('window-all-closed', (e) => e.preventDefault?.()); // vive na bandeja
app.on('will-quit', () => globalShortcut.unregisterAll());

app.whenReady().then(() => {
  blindarSessao();
  criarJanela();
  registrarIpc();
  tray = new Tray(icone('offline'));
  tray.on('click', () => tray.popUpContextMenu());
  atualizarBandeja();
  const atalhos = [[cfg.atalhoEscuta, () => ligarEscuta()], [cfg.atalhoMostrar, alternarJanela]];
  for (const [ac, fn] of atalhos) { try { if (!globalShortcut.register(ac, fn)) log('atalho ocupado:', ac); } catch (e) { log('atalho inválido:', ac); } }
  screen.on('display-removed', () => { if (!st.mover) posicionar(); });
  verificarServidor();
  setInterval(verificarServidor, 3000);
  setInterval(vigiarCursor, 50); // fora do ar: a bandeja avisa e tenta de novo a cada 3 s
  log('iniciou', `porta ${conn.porta}`);
});
