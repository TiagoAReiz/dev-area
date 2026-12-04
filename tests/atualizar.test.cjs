'use strict';
// Atualização rápida: versões, portão (conversas ocupadas), troca de servidor (handover) e o fluxo completo
// num servidor de teste com um atualizador falso (DEV_AREA_ATUALIZADOR) e uma "versão nova" copiada do plugin.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');

const PLUGIN = path.join(__dirname, '..', 'plugin');
const APP = path.join(PLUGIN, 'app');
const temSdk = fs.existsSync(path.join(APP, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'));
const mod = () => import('../plugin/app/atualizar.mjs');
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const escrever = (arq, obj) => { fs.mkdirSync(path.dirname(arq), { recursive: true }); fs.writeFileSync(arq, typeof obj === 'string' ? obj : JSON.stringify(obj)); };

// instalação falsa do Claude Code: installed_plugins.json + known_marketplaces.json + pasta do plugin
function instalacaoFalsa(versao, { comSdk = true } = {}) {
  const cfg = tmp('cfg-');
  const dir = path.join(cfg, 'plugins', 'cache', 'dev-area', 'dev-area', versao);
  escrever(path.join(dir, '.claude-plugin', 'plugin.json'), { name: 'dev-area', version: versao });
  escrever(path.join(dir, 'app', 'server.mjs'), '// falso');
  if (comSdk) fs.mkdirSync(path.join(dir, 'app', 'node_modules', '@anthropic-ai', 'claude-agent-sdk'), { recursive: true });
  escrever(path.join(cfg, 'plugins', 'installed_plugins.json'), { version: 2, plugins: { 'dev-area@dev-area': [{ scope: 'user', installPath: dir, version: versao }] } });
  const mk = path.join(cfg, 'plugins', 'marketplaces', 'dev-area');
  escrever(path.join(mk, '.claude-plugin', 'marketplace.json'), { name: 'dev-area', plugins: [{ name: 'dev-area', source: './plugin' }] });
  escrever(path.join(mk, 'plugin', '.claude-plugin', 'plugin.json'), { name: 'dev-area', version: versao });
  escrever(path.join(cfg, 'plugins', 'known_marketplaces.json'), { 'dev-area': { source: { source: 'github', repo: 'dono/dev-area' }, installLocation: mk } });
  return { cfg, dir };
}

test('compara versões', async () => {
  const { compararVersoes } = await mod();
  assert.equal(compararVersoes('0.16.10', '0.16.9'), 1);
  assert.equal(compararVersoes('0.16.2', '0.16.2'), 0);
  assert.equal(compararVersoes('0.9.0', '0.16.0'), -1);
  assert.equal(compararVersoes('v1.0.0', '1.0'), 0);
  assert.equal(compararVersoes('1.0.0-beta', '1.0.0'), -1);
  assert.equal(compararVersoes('1.0.0', '1.0.0-beta'), 1);
});

test('portão: conversas ocupadas', async () => {
  const { conversasOcupadas } = await mod();
  const oc = conversasOcupadas([
    { id: 'a', titulo: 'A', status: 'trabalhando' },
    { id: 'b', titulo: 'B', status: 'pronta', pendentes: 1 },
    { id: 'c', titulo: 'C', status: 'pronta', agentesAtivos: 2 },
    { id: 'd', titulo: 'D', status: 'pronta' },
    { id: 'e', titulo: 'E', status: 'limite' },
    { id: 'f', titulo: 'F', status: 'esperando' },
  ]);
  assert.deepEqual(oc.map((o) => `${o.id}:${o.motivo}`), ['a:trabalhando', 'b:esperando você', 'c:2 agentes em segundo plano', 'f:esperando você']);
});

test('acha a versão instalada, a do marketplace e a do GitHub', async () => {
  const { pluginInstalado, marketplaceLocal, versaoRemota } = await mod();
  const { cfg, dir } = instalacaoFalsa('1.2.3');
  try {
    assert.deepEqual(pluginInstalado({ configDir: cfg }), { dir, versao: '1.2.3' });
    const mk = marketplaceLocal({ configDir: cfg });
    assert.equal(mk.versao, '1.2.3');
    assert.equal(mk.repo, 'dono/dev-area');
    assert.equal(pluginInstalado({ configDir: tmp('vazio-') }), null);
    let pedida;
    const fetcher = async (u) => { pedida = u; return { ok: true, json: async () => ({ version: '2.0.0' }) }; };
    assert.equal(await versaoRemota({ repo: mk.repo, ref: mk.ref, sub: mk.sub, fetcher }), '2.0.0');
    assert.equal(pedida, 'https://api.github.com/repos/dono/dev-area/contents/plugin/.claude-plugin/plugin.json', 'API primeiro (sem cache de CDN)');
    // API fora do ar: cai no raw
    const pedidas = [];
    const soRaw = async (u) => { pedidas.push(u); return u.includes('api.github.com') ? { ok: false } : { ok: true, json: async () => ({ version: '2.0.1' }) }; };
    assert.equal(await versaoRemota({ repo: mk.repo, ref: mk.ref, sub: mk.sub, fetcher: soRaw }), '2.0.1');
    assert.equal(pedidas[1], 'https://raw.githubusercontent.com/dono/dev-area/HEAD/plugin/.claude-plugin/plugin.json');
    assert.equal(await versaoRemota({ repo: 'x/y', url: 'off', fetcher }), null);
    assert.equal(await versaoRemota({ repo: 'x/y', fetcher: async () => { throw new Error('sem rede'); } }), null);
  } finally { fs.rmSync(cfg, { recursive: true, force: true }); }
});

// Atualizador com tudo falso: exec (atualizador/npm), spawn (trocador) e encerrar.
async function montar({ versaoInstalada = '1.1.0', ocupadas = [], execFalha = false, comSdk = true } = {}) {
  const { Atualizador } = await mod();
  const { cfg, dir } = instalacaoFalsa(versaoInstalada, { comSdk });
  const home = tmp('home-');
  const chamadas = { exec: [], spawn: [], encerrou: 0, eventos: [] };
  let lista = ocupadas;
  const a = new Atualizador({
    versaoAtual: '1.0.0', appDir: path.join(home, 'antigo', 'app'), porta: 1, arqPendente: path.join(home, 'atualizacao.json'),
    log: 'ignore', sessoes: () => lista, emitir: (ev) => chamadas.eventos.push(ev.atualizacao.fase), encerrar: () => chamadas.encerrou++,
    env: { DEV_AREA_ATUALIZADOR: 'atualizador-falso', DEV_AREA_VERSAO_URL: 'off' }, configDir: cfg, intervaloLivre: 20,
    exec: (cmd, opts, cb) => { chamadas.exec.push(cmd); setTimeout(() => (execFalha ? cb(new Error('x'), '', 'falhou feio') : cb(null, 'ok', '')), 5); },
    spawn: (bin, args, opts) => { chamadas.spawn.push({ bin, args, opts }); return { pid: 999, unref() {} }; },
  });
  const limpar = () => { fs.rmSync(cfg, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); };
  return { a, chamadas, dir, home, limpar, livrar: () => { lista = []; } };
}
const esperarFase = async (a, fases, ms = 3000) => {
  const ate = Date.now() + ms;
  while (!fases.includes(a.estado().fase)) { if (Date.now() > ate) throw new Error(`fase ficou em ${a.estado().fase}`); await dormir(10); }
  return a.estado();
};

test('atualizador: verifica, baixa e entrega para o trocador', async () => {
  const { a, chamadas, dir, home, limpar } = await montar();
  try {
    const v = await a.verificar({ forcar: true });
    assert.equal(v.temNova, true);
    assert.equal(v.disponivel, '1.1.0');
    a.iniciar({ conversa: 'abc' });
    assert.equal(a.iniciar().fase, 'baixando', 'pedir de novo não roda outra vez');
    await esperarFase(a, ['reiniciando']);
    await dormir(400);
    assert.deepEqual(chamadas.exec, ['atualizador-falso'], 'sem npm: a versão nova já tem dependências');
    assert.equal(chamadas.spawn.length, 1);
    const { bin, args, opts } = chamadas.spawn[0];
    assert.equal(bin, process.execPath);
    assert.equal(args[0], path.join(home, 'antigo', 'app', 'trocar.mjs'), 'o trocador é o da versão que está rodando');
    const dados = JSON.parse(args[1]);
    assert.equal(dados.para, path.join(dir, 'app'));
    assert.equal(dados.pidAntigo, process.pid);
    assert.equal(opts.detached, true);
    assert.equal(chamadas.encerrou, 1);
    const p = JSON.parse(fs.readFileSync(path.join(home, 'atualizacao.json'), 'utf8'));
    assert.deepEqual([p.de, p.para, p.conversa], ['1.0.0', '1.1.0', 'abc']);
    assert.deepEqual(chamadas.eventos.slice(-3), ['baixando', 'preparando', 'reiniciando']);
  } finally { limpar(); }
});

test('atualizador: recusa com conversa ocupada; "quando ficar livre" espera e pode cancelar', async () => {
  const ocupada = [{ id: 'x', titulo: 'Refatorar', status: 'trabalhando' }];
  let m = await montar({ ocupadas: ocupada });
  try {
    assert.throws(() => m.a.iniciar(), (e) => e.status === 409 && e.ocupadas.length === 1 && /Refatorar/.test(e.message));
    assert.equal(m.chamadas.exec.length, 0, 'recusou sem baixar');
    m.a.iniciar({ quandoLivre: true });
    const st = await esperarFase(m.a, ['esperando-livre']);
    assert.match(st.mensagem, /"Refatorar" \(trabalhando\)/);
    m.a.cancelar();
    await dormir(80);
    assert.equal(m.a.estado().fase, 'ocioso');
    assert.equal(m.chamadas.spawn.length, 0, 'cancelou: não troca');
  } finally { m.limpar(); }

  m = await montar({ ocupadas: ocupada });
  try {
    m.a.iniciar({ quandoLivre: true });
    await esperarFase(m.a, ['esperando-livre']);
    await dormir(60);
    assert.equal(m.chamadas.spawn.length, 0);
    m.livrar();
    await esperarFase(m.a, ['reiniciando']);
    await dormir(400);
    assert.equal(m.chamadas.spawn.length, 1, 'ficou livre: troca');
  } finally { m.limpar(); }
});

test('atualizador: já na mais nova, erro do atualizador e dependências da versão nova', async () => {
  let m = await montar({ versaoInstalada: '1.0.0' });
  try {
    m.a.iniciar();
    const st = await esperarFase(m.a, ['ocioso']);
    assert.match(st.mensagem, /mais nova/);
    assert.equal(m.chamadas.spawn.length, 0);
  } finally { m.limpar(); }

  m = await montar({ execFalha: true });
  try {
    m.a.iniciar();
    const st = await esperarFase(m.a, ['erro']);
    assert.match(st.erro, /falhou feio/);
    m.a.iniciar(); // dá para tentar de novo
    await esperarFase(m.a, ['erro']);
    assert.equal(m.chamadas.exec.length, 2);
  } finally { m.limpar(); }

  m = await montar({ comSdk: false });
  try {
    m.a.iniciar();
    await esperarFase(m.a, ['reiniciando']);
    assert.match(m.chamadas.exec[1], /^npm install/);
    await dormir(400);
  } finally { m.limpar(); }
});

test('atualizador: servidor novo lê o pendente (ok e quando voltou para a antiga)', async () => {
  const m = await montar();
  try {
    const arq = path.join(m.home, 'atualizacao.json');
    escrever(arq, { de: '1.0.0', para: '1.1.0', conversa: 'c1', t: Date.now() });
    assert.deepEqual(m.a.lerPendente('1.1.0'), { ok: true, de: '1.0.0', para: '1.1.0', conversa: 'c1' });
    assert.ok(!fs.existsSync(arq), 'pendente apagado');
    escrever(arq, { de: '1.0.0', para: '1.1.0', conversa: 'c1', t: Date.now(), falhou: true });
    assert.equal(m.a.lerPendente('1.0.0').ok, false);
    assert.equal(m.a.estado().fase, 'erro');
    escrever(arq, { de: '1.0.0', para: '1.1.0', t: Date.now() - 3600_000 });
    assert.equal(m.a.lerPendente('1.1.0'), null, 'pendente velho é ignorado');
    assert.equal(m.a.lerPendente('1.1.0'), null, 'sem pendente');
  } finally { m.limpar(); }
});

test('trocador: espera o antigo sair, sobe o novo; se o novo não subir, volta o antigo', async () => {
  const { trocarServidor } = await mod();
  let vivo = true;
  setTimeout(() => { vivo = false; }, 60);
  const subidos = [];
  let r = await trocarServidor({ de: '/v1/app', para: '/v2/app', porta: 1, pidAntigo: 10, passo: 10,
    existe: (pid) => (pid === 10 ? vivo : true),
    spawn: (bin, args) => { subidos.push(args[0]); return { pid: 20, unref() {} }; },
    saude: async () => (vivo ? { pid: 10 } : { pid: 20, versao: '2.0.0' }) });
  assert.deepEqual(r, { ok: true, pid: 20, versao: '2.0.0' });
  assert.deepEqual(subidos, [path.join('/v2/app', 'server.mjs')]);

  const pend = path.join(tmp('pend-'), 'atualizacao.json');
  escrever(pend, { de: '1', para: '2', t: Date.now() });
  const sub2 = [];
  let n = 0;
  r = await trocarServidor({ de: '/v1/app', para: '/v2/app', porta: 1, pidAntigo: 10, passo: 10, prazoMs: 200, pendente: pend,
    existe: (pid) => pid !== 10 && pid !== 21, // o novo (21) morre logo
    spawn: (bin, args) => { sub2.push(args[0]); return { pid: 21 + n++ * 10, unref() {} }; },
    saude: async () => (n > 1 ? { pid: 31, versao: '1' } : null) });
  assert.equal(r.ok, false);
  assert.equal(r.voltou, true);
  assert.deepEqual(sub2, [path.join('/v2/app', 'server.mjs'), path.join('/v1/app', 'server.mjs')]);
  assert.equal(JSON.parse(fs.readFileSync(pend, 'utf8')).falhou, true);
  fs.rmSync(path.dirname(pend), { recursive: true, force: true });
});

test('escutar: tenta de novo enquanto a porta está ocupada', async () => {
  const { escutar, esperarSair } = await mod();
  const ocupante = net.createServer();
  await new Promise((ok) => ocupante.listen(0, '127.0.0.1', ok));
  const porta = ocupante.address().port;
  setTimeout(() => ocupante.close(), 300);
  const srv = net.createServer();
  const t0 = Date.now();
  await escutar(srv, porta, '127.0.0.1', { tentativas: 20, intervalo: 50 });
  assert.ok(Date.now() - t0 >= 250, 'esperou a porta liberar');
  srv.close();
  const outro = net.createServer();
  await new Promise((ok) => outro.listen(0, '127.0.0.1', ok));
  await assert.rejects(escutar(net.createServer(), outro.address().port, '127.0.0.1', { tentativas: 2, intervalo: 10 }), /EADDRINUSE/);
  outro.close();
  assert.equal(await esperarSair(1, { existe: () => true, ms: 50, passo: 10 }), false);
  assert.equal(await esperarSair(1, { existe: () => false }), true);
});

test('fluxo completo: POST /api/atualizar troca o servidor pela versão nova na mesma porta', { skip: !temSdk && 'rode npm install em plugin/app', timeout: 120_000 }, async () => {
  const raiz = tmp('atz-');
  const home = path.join(raiz, 'home');
  const cfg = path.join(raiz, 'cfg');
  const proj = path.join(raiz, 'proj');
  fs.mkdirSync(proj, { recursive: true });
  // "versão nova": cópia do plugin com versão 9.9.9 (node_modules por junção para não instalar nada)
  const nova = path.join(cfg, 'plugins', 'cache', 'dev-area', 'dev-area', '9.9.9');
  fs.cpSync(PLUGIN, nova, { recursive: true, filter: (o) => !o.includes(`${path.sep}node_modules`) });
  fs.symlinkSync(fs.realpathSync(path.join(APP, 'node_modules')), path.join(nova, 'app', 'node_modules'), 'junction');
  for (const arq of [path.join(nova, '.claude-plugin', 'plugin.json'), path.join(nova, 'app', 'package.json')]) {
    const j = JSON.parse(fs.readFileSync(arq, 'utf8')); j.version = '9.9.9'; fs.writeFileSync(arq, JSON.stringify(j));
  }
  const atual = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8')).version;
  const instalados = path.join(cfg, 'plugins', 'installed_plugins.json');
  const inst = (dir, v) => escrever(instalados, { version: 2, plugins: { 'dev-area@dev-area': [{ scope: 'user', installPath: dir, version: v }] } });
  inst(PLUGIN, atual);
  // atualizador falso: "instala" a 9.9.9
  const falso = path.join(raiz, 'atualizador-falso.cjs');
  fs.writeFileSync(falso, `require('fs').writeFileSync(${JSON.stringify(instalados)}, JSON.stringify({ version: 2, plugins: { 'dev-area@dev-area': [{ scope: 'user', installPath: ${JSON.stringify(nova)}, version: '9.9.9' }] } })); console.log('instalado 9.9.9');`);

  const porta = 4900 + Math.floor(Math.random() * 90);
  const B = `http://127.0.0.1:${porta}`;
  const env = { ...process.env, DEV_AREA_HOME: home, DEV_AREA_PORTA: String(porta), CLAUDE_CONFIG_DIR: cfg,
    DEV_AREA_VERSAO_URL: 'off', DEV_AREA_ATUALIZADOR: `"${process.execPath}" "${falso}"` };
  const antigo = spawn(process.execPath, [path.join(APP, 'server.mjs')], { env, stdio: 'ignore' });
  const saiu = new Promise((ok) => antigo.on('exit', ok));
  const saude = async () => { try { const r = await fetch(`${B}/api/saude`); return r.ok ? r.json() : null; } catch { return null; } };
  let pidNovo = null;
  try {
    let s0;
    for (let i = 0; i < 60 && !(s0 = await saude()); i++) await dormir(150);
    assert.equal(s0.versao, atual);
    const token = fs.readFileSync(path.join(home, 'app', 'token'), 'utf8').trim();
    const H = { cookie: `devarea_${porta}=${token}`, 'content-type': 'application/json' };
    const { sessao } = await (await fetch(`${B}/api/sessoes`, { method: 'POST', headers: H, body: JSON.stringify({ pasta: proj, titulo: 'Fica depois da troca' }) })).json();

    const v = (await (await fetch(`${B}/api/atualizar?verificar`, { headers: H })).json()).atualizacao;
    assert.equal(v.temNova, false, 'instalada = rodando e marketplace sem clone');
    assert.equal((await fetch(`${B}/api/atualizar`, { method: 'POST' })).status, 401, 'sem cookie não atualiza');

    const r = await fetch(`${B}/api/atualizar`, { method: 'POST', headers: H, body: JSON.stringify({ conversa: sessao.id }) });
    assert.equal(r.status, 200);
    let s1;
    for (let i = 0; i < 300; i++) {
      s1 = await saude();
      if (s1?.versao === '9.9.9') break;
      await dormir(200);
    }
    assert.equal(s1?.versao, '9.9.9', 'voltou na versão nova');
    pidNovo = s1.pid;
    assert.notEqual(s1.pid, s0.pid, 'é outro processo');
    await Promise.race([saiu, dormir(5000)]);
    assert.notEqual(antigo.exitCode, null, 'o antigo saiu');

    const est = await (await fetch(`${B}/api/estado`, { headers: H })).json();
    assert.equal(est.versao, '9.9.9');
    const mesma = est.sessoes.find((x) => x.id === sessao.id);
    assert.equal(mesma?.titulo, 'Fica depois da troca', 'mesma conversa, mesmo cookie');
    assert.match(est.atualizacao.mensagem, new RegExp(`${atual.replace(/\./g, '\\.')} → 9\\.9\\.9`));
    assert.ok(!fs.existsSync(path.join(home, 'app', 'atualizacao.json')));
    const evs = (await (await fetch(`${B}/api/sessoes/${sessao.id}`, { headers: H })).json()).eventos;
    assert.ok(evs.some((e) => e.k === 'user' && e.origem === 'atualizacao' && e.texto.includes('9.9.9')), 'avisou a conversa que pediu');

    // de novo: já está na mais nova (idempotente, não reinicia). quandoLivre: a conversa avisada pode estar rodando.
    await fetch(`${B}/api/atualizar`, { method: 'POST', headers: H, body: JSON.stringify({ quandoLivre: true }) });
    let st;
    for (let i = 0; i < 50; i++) {
      st = (await (await fetch(`${B}/api/atualizar`, { headers: H })).json()).atualizacao;
      if (st.fase === 'ocioso' && /mais nova/.test(st.mensagem || '')) break;
      await dormir(150);
    }
    assert.match(st.mensagem, /mais nova/);
    assert.equal((await saude()).pid, pidNovo);
    await fetch(`${B}/api/desligar`, { method: 'POST', headers: H });
    for (let i = 0; i < 40 && (await saude()); i++) await dormir(150);
  } finally {
    antigo.kill();
    if (pidNovo) try { process.kill(pidNovo); } catch { /* já saiu */ }
    await dormir(300);
    fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
