// Overlay do Jorel: lógica pura da app de desktop (overlay-jorel/lib/nucleo.cjs) e da página (/jorel/overlay: lib/overlay.ts e o VAD
// de lib/reconhecedor-overlay.ts). A UI do Electron tem teste manual (overlay-jorel/README.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const N = require('../overlay-jorel/lib/nucleo.cjs');
const pagina = () => import('../plugin/app/tela/lib/overlay.ts');
const vad = () => import('../plugin/app/tela/lib/reconhecedor-overlay.ts');

test('config: padrões, limites e lixo', () => {
  assert.deepEqual(N.lerConfig('não é json'), N.lerConfig({}));
  const c = N.lerConfig({});
  assert.equal(c.largura, 560); assert.equal(c.lado, 'direita'); assert.equal(c.sumirSeg, 25); assert.equal(c.indicador, 'ativo');
  assert.equal(c.atalhoEscuta, 'Control+Alt+J'); assert.equal(c.atalhoMostrar, 'Control+Alt+K'); assert.equal(c.posicao, null);
  const d = N.lerConfig({ largura: 99999, opacidade: 0.01, sumirSeg: -3, indicador: 'x', lado: 'esquerda', porta: 70000, posicao: { x: 1, y: 2, width: 10, height: 10 } });
  assert.equal(d.largura, 1600); assert.equal(d.opacidade, 0.3); assert.equal(d.sumirSeg, 0); assert.equal(d.indicador, 'ativo');
  assert.equal(d.lado, 'esquerda'); assert.equal(d.porta, 0); assert.equal(d.posicao, null, 'posição pequena demais é descartada');
  assert.deepEqual(N.lerConfig({ posicao: { x: 10.4, y: 20, width: 500, height: 800 } }).posicao, { x: 10, y: 20, width: 500, height: 800 });
  assert.deepEqual(N.configParaPagina(c), { sumirSeg: 25, indicador: 'ativo', opacidade: c.opacidade });
});

test('conexão: só 127.0.0.1, cookie por porta, token só no cookie', () => {
  const c = N.conexao({ cfg: {}, env: { DEV_AREA_PORTA: '4871', DEV_AREA_HOME: path.join('/tmp', 'h') }, home: '/home/x' });
  assert.equal(c.base, 'http://127.0.0.1:4871'); assert.equal(c.cookie, 'devarea_4871'); assert.equal(c.urlOverlay, 'http://127.0.0.1:4871/jorel/overlay');
  assert.equal(c.arquivoToken, path.join('/tmp', 'h', 'app', 'token'));
  const p = N.conexao({ cfg: {}, env: {}, home: '/home/x' });
  assert.equal(p.porta, 4848); assert.equal(p.arquivoToken, path.join('/home/x', '.dev-area', 'app', 'token'));
  assert.equal(N.conexao({ cfg: { porta: 5000 }, env: { DEV_AREA_PORTA: '4871' } }).porta, 5000);
  const k = N.cookieDeAcesso(c, 'abc', 1000);
  assert.deepEqual(k, { url: 'http://127.0.0.1:4871', name: 'devarea_4871', value: 'abc', path: '/', httpOnly: true, sameSite: 'strict', expirationDate: 1000 + 365 * 24 * 3600 });
  assert.throws(() => N.cookieDeAcesso(c, ''));
  assert.equal(N.cabecalhoCookie(c, 'abc'), 'devarea_4871=abc');
});

test('rede: nada sai do localhost', () => {
  const b = 'http://127.0.0.1:4871';
  assert.ok(N.requisicaoPermitida(`${b}/api/eventos`, b));
  assert.ok(N.requisicaoPermitida('ws://127.0.0.1:4871/_next/hmr', b));
  assert.ok(N.requisicaoPermitida('data:image/png;base64,xx', b));
  assert.ok(!N.requisicaoPermitida('https://fonts.googleapis.com/x', b));
  assert.ok(!N.requisicaoPermitida('http://127.0.0.1:4848/api/saude', b), 'outra porta também não');
  assert.ok(!N.requisicaoPermitida('http://localhost:4871/', b));
  assert.ok(!N.requisicaoPermitida('lixo', b));
  assert.ok(N.mesmaOrigem(`${b}/jorel/overlay?x=1`, b));
  assert.ok(!N.mesmaOrigem('https://example.com', b));
});

test('posição: lado do monitor ativo, altura grande, lembrada só se ainda cabe num monitor', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(N.posicaoPadrao(area, N.lerConfig({})), { x: 1920 - 560 - 12, y: 12, width: 560, height: 1016 });
  assert.deepEqual(N.posicaoPadrao(area, N.lerConfig({ lado: 'esquerda', altura: 600 })), { x: 12, y: 12, width: 560, height: 600 });
  const segundo = { x: 1920, y: 0, width: 2560, height: 1400 };
  assert.equal(N.posicaoPadrao(segundo, N.lerConfig({})).x, 1920 + 2560 - 560 - 12);
  const lembrada = { x: 2000, y: 100, width: 560, height: 900 };
  assert.deepEqual(N.escolherPosicao(N.lerConfig({ posicao: lembrada }), area, [area, segundo]), lembrada);
  assert.deepEqual(N.escolherPosicao(N.lerConfig({ posicao: lembrada }), area, [area]), N.posicaoPadrao(area, N.lerConfig({})), 'monitor desligado: volta ao padrão');
  assert.equal(N.posicaoPadrao({ x: 0, y: 0, width: 400, height: 300 }, N.lerConfig({})).width, 376, 'tela estreita: cabe');
});

test('visibilidade e click-through da janela', () => {
  assert.equal(N.janelaDeveAparecer({ online: false, paginaQuer: true }), false);
  assert.equal(N.janelaDeveAparecer({ online: true, paginaQuer: true, ocultoPeloUsuario: false }), true);
  assert.equal(N.janelaDeveAparecer({ online: true, paginaQuer: true, ocultoPeloUsuario: true }), false);
  assert.equal(N.janelaDeveAparecer({ online: true, paginaQuer: false, mover: true }), true);
  assert.equal(N.ocultoDepoisDoConteudo(true, false, true), false, 'conteúdo novo desfaz o ocultar');
  assert.equal(N.ocultoDepoisDoConteudo(true, true, true), true);
  assert.equal(N.ignorarMouse({ mouseDentro: false, mover: false }), true);
  assert.equal(N.ignorarMouse({ mouseDentro: true }), false);
  assert.equal(N.ignorarMouse({ mover: true }), false);
  const janela = { x: 1000, y: 100, width: 560, height: 900 };
  const areas = N.validarAreas([{ x: 12, y: 12, width: 536, height: 300 }, { x: 'a' }, { x: 0, y: 0, width: 0, height: 5 }]);
  assert.equal(areas.length, 1);
  assert.ok(N.cursorSobreAreas({ x: 1100, y: 200 }, janela, areas));
  assert.ok(!N.cursorSobreAreas({ x: 1100, y: 600 }, janela, areas), 'dentro da janela, fora do cartão: atravessa');
  assert.ok(!N.cursorSobreAreas({ x: 900, y: 200 }, janela, areas), 'fora da janela');
});

test('IPC: validação estreita', () => {
  assert.deepEqual(N.validarAplicar({ arquivo: 'a.ts', linha: 3, antes: 'x', depois: 'y', extra: 1 }), { arquivo: 'a.ts', linha: 3, antes: 'x', depois: 'y' });
  assert.equal(N.validarAplicar({ arquivo: 'a.ts', linha: -2, antes: 'x', depois: '' }).linha, 1);
  assert.throws(() => N.validarAplicar({ arquivo: '', antes: 'x', depois: 'y' }));
  assert.throws(() => N.validarAplicar({ arquivo: 'a', antes: '   ', depois: 'y' }));
  assert.throws(() => N.validarAplicar({ arquivo: 'a', antes: 'x'.repeat(500000), depois: 'y' }));
  assert.throws(() => N.validarAbrir(null));
  const e = N.validarEstado({ jorel: 1, conversa: true, indicador: 'hackear', pasta: 5 });
  assert.deepEqual([e.jorel, e.conversa, e.indicador, e.pasta], [false, true, 'ocioso', '']);
});

test('aplicar sugestão: só dentro da pasta, acha o trecho perto da linha e mantém CRLF', () => {
  const raiz = path.resolve('/proj');
  assert.equal(N.resolverArquivo('src/a.ts', raiz), path.join(raiz, 'src', 'a.ts'));
  assert.equal(N.resolverArquivo('../fora.ts', raiz), null);
  assert.equal(N.resolverArquivo(path.resolve('/etc/passwd'), raiz), null);
  assert.equal(N.resolverArquivo('a.ts', ''), null);
  assert.equal(N.resolverArquivo('.', raiz), null, 'a própria pasta não é arquivo');
  const arq = 'a\nx = 1\nb\nx = 1\nc\n';
  assert.deepEqual(N.localizarTrecho(arq, 'x = 1', 4), { ini: 3, fim: 3 });
  assert.deepEqual(N.aplicarSugestao(arq, 'x = 1', 'x = 2', 4), { texto: 'a\nx = 1\nb\nx = 2\nc\n', linha: 4 });
  assert.equal(N.aplicarSugestao(arq, 'nao existe', 'y'), null);
  const crlf = 'function f() {\r\n  var t = 1;  \r\n  return t;\r\n}\r\n';
  const r = N.aplicarSugestao(crlf, '  var t = 1;\n  return t;', '  return 1;');
  assert.equal(r.texto, 'function f() {\r\n  return 1;\r\n}\r\n');
});

test('bandeja: microfone ligado fica óbvio; ícone sem arquivo', () => {
  assert.equal(N.situacaoDaBandeja({ online: false }).icone, 'offline');
  assert.match(N.situacaoDaBandeja({ online: false }).texto, /fora do ar/);
  assert.match(N.situacaoDaBandeja({ online: true, jorel: false }).texto, /fora da conversa/);
  const s = N.situacaoDaBandeja({ online: true, jorel: true, conversa: true, ouvindo: true, mudo: true });
  assert.equal(s.icone, 'microfone'); assert.match(s.texto, /Microfone LIGADO · ouvindo · mudo/);
  assert.match(N.situacaoDaBandeja({ online: true, jorel: true, conversa: false }).texto, /Microfone desligado/);
  const b = N.bitmapIcone('microfone', 16);
  assert.equal(b.length, 16 * 16 * 4);
  assert.equal(b[(8 * 16 + 8) * 4 + 3], 255, 'miolo opaco');
  assert.equal(b[3], 0, 'canto transparente');
});

test('página: conteúdo aparece, some sozinho, fixar, mouse em cima e dispensar', async () => {
  const p = await pagina();
  let c = p.conteudoInicial();
  assert.equal(p.deveSumir(c, 0, 25), false);
  c = p.aoConteudoNovo(c, 1000);
  assert.equal(c.visivel, true);
  assert.equal(p.deveSumir(c, 25999, 25), false);
  assert.equal(p.deveSumir(c, 26000, 25), true);
  assert.equal(p.deveSumir(c, 99999999, 0), false, 'sumirSeg 0 = nunca');
  const dentro = p.aoMouse(c, true, 5000);
  assert.equal(p.deveSumir(dentro, 99999, 25), false, 'mouse em cima segura');
  const saiu = p.aoMouse(dentro, false, 50000);
  assert.equal(p.deveSumir(saiu, 74999, 25), false, 'saiu: o relógio recomeça');
  assert.equal(p.deveSumir(saiu, 75000, 25), true);
  const fixo = p.aoFixar(c, true, 1000);
  assert.equal(p.deveSumir(fixo, 1e9, 25), false);
  const fora = p.aoDispensar(fixo);
  assert.deepEqual([fora.visivel, fora.fixado], [false, false]);
  assert.equal(p.aoMostrar(fora, 7).visivel, true);
});

test('página: indicador, janela, chave do conteúdo, config e diff lado a lado', async () => {
  const p = await pagina();
  const ocioso = { conversa: false, ouvindo: false, falando: false, trabalhando: false };
  assert.equal(p.estadoDoIndicador(ocioso), 'ocioso');
  assert.equal(p.estadoDoIndicador({ ...ocioso, ouvindo: true }), 'ouvindo');
  assert.equal(p.estadoDoIndicador({ ...ocioso, ouvindo: true, trabalhando: true }), 'pensando');
  assert.equal(p.estadoDoIndicador({ ...ocioso, falando: true, trabalhando: true }), 'falando');
  assert.equal(p.indicadorVisivel('ativo', ocioso), false);
  assert.equal(p.indicadorVisivel('ativo', { ...ocioso, conversa: true }), true);
  assert.equal(p.indicadorVisivel('sempre', ocioso), true);
  assert.equal(p.indicadorVisivel('nunca', { ...ocioso, conversa: true }), false);
  assert.equal(p.janelaVisivel(false, false), false);
  assert.equal(p.janelaVisivel(true, false), true);
  assert.equal(p.chaveDoConteudo('t1', null), 't1|');
  assert.equal(p.chaveDoConteudo(null, { chave: 'k', texto: '' }), '|');
  assert.equal(p.chaveDoConteudo('t1', { chave: 'k', texto: '- a' }), 't1|k');
  assert.deepEqual(p.lerConfigOverlay({ sumirSeg: '10', indicador: 'nunca' }), { sumirSeg: 10, indicador: 'nunca' });
  assert.deepEqual(p.lerConfigOverlay({ sumirSeg: 'x' }), p.CONFIG_OVERLAY_PADRAO);
  const l = p.linhasLadoALado([{ t: ' ', s: 'a' }, { t: '-', s: 'b' }, { t: '-', s: 'c' }, { t: '+', s: 'B' }, { t: ' ', s: 'd' }, { t: '+', s: 'e' }], 10);
  assert.deepEqual(l.map((x) => x.t), ['igual', 'mudou', 'saiu', 'igual', 'entrou']);
  assert.deepEqual(l[1], { t: 'mudou', esq: { n: 11, s: 'b' }, dir: { n: 11, s: 'B' } });
  assert.deepEqual(l[2], { t: 'saiu', esq: { n: 12, s: 'c' }, dir: null });
  assert.deepEqual(l[3], { t: 'igual', esq: { n: 13, s: 'd' }, dir: { n: 12, s: 'd' } });
  assert.deepEqual(l[4], { t: 'entrou', esq: null, dir: { n: 13, s: 'e' } });
});

test('VAD do reconhecimento na overlay: estalo não vira fala; frase curta é descartada; pausa fecha a frase', async () => {
  const { passoVad, vadInicial, VAD_PADRAO } = await vad();
  const rodar = (seq) => {
    let v = vadInicial(); const evs = [];
    for (const [nivel, t] of seq) { const r = passoVad(v, nivel, t, VAD_PADRAO); v = r.v; if (r.evento) evs.push(r.evento); }
    return evs;
  };
  assert.deepEqual(rodar([[0.005, 0], [0.2, 50], [0.005, 100]]), ['talvez', 'cancelar'], 'estalo');
  const fala = [[0.005, 0]];
  for (let t = 50; t <= 1500; t += 50) fala.push([0.2, t]);
  for (let t = 1550; t <= 2600; t += 50) fala.push([0.005, t]);
  assert.deepEqual(rodar(fala), ['talvez', 'inicio', 'fim']);
  const curta = [[0.005, 0], [0.2, 50], [0.2, 100], [0.2, 200], [0.2, 250]];
  for (let t = 300; t <= 1300; t += 50) curta.push([0.005, t]);
  assert.deepEqual(rodar(curta), ['talvez', 'inicio', 'descartar']);
  // ruído de fundo abaixo do mínimo é aprendido e sobe o limiar
  let v = vadInicial();
  for (let t = 0; t < 3000; t += 50) v = passoVad(v, 0.01, t).v;
  assert.equal(passoVad(v, 0.025, 3050).evento, null, 'ruído aprendido: 0.025 fica abaixo do limiar');
  // barulho constante acima do mínimo: fecha no teto e depois esse nível vira ruído de fundo
  const constante = [];
  for (let t = 1000; t <= VAD_PADRAO.maxFalaMs + 6000; t += 50) constante.push([0.05, t]);
  assert.deepEqual(rodar(constante), ['talvez', 'inicio', 'fim'], 'depois do teto, o mesmo nível não dispara de novo');
});
