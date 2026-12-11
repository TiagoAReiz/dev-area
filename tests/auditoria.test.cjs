'use strict';
// Trilha de auditoria (plugin/app/auditoria.mjs): gravação, filtros, segredos, o observador das conversas,
// os ganchos de vigias e push e a rota /api/auditoria no servidor de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const carregar = () => import('../plugin/app/auditoria.mjs');
const tmp = (p = 'audit-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const HORA = 3600e3;

// conversa falsa com o mínimo que o observador lê
function conversaFalsa(meta = {}, eventos = []) {
  return { meta: { id: 's1', titulo: 'Conversa 1', pasta: '/tmp/proj', ...meta }, eventos: () => eventos };
}

test('registrar grava um JSONL por dia, emite ao vivo e listar devolve o mais novo primeiro', async () => {
  const { Auditoria } = await carregar();
  const dir = tmp();
  const vistos = [];
  let agora = new Date(2026, 11, 10, 23, 50).getTime();
  const a = new Auditoria({ dir, emitir: (x) => vistos.push(x), agora: () => agora });
  a.registrar({ cat: 'comando', acao: 'Bash', resumo: 'ls', resultado: 'ok', gatilho: 'voce', permissao: 'aprovada' });
  agora += 20 * 60e3; // vira o dia
  a.registrar({ cat: 'vigia', acao: 'Vigia disparou', resultado: 'info', gatilho: 'vigia' });
  a.registrar({ cat: 'leitura', acao: 'Read', resultado: 'ok', gatilho: 'voce', rotina: true });
  assert.deepEqual(fs.readdirSync(dir).sort(), ['2026-12-10.jsonl', '2026-12-11.jsonl']);
  assert.equal(vistos.length, 3);
  const { itens, mais } = a.listar();
  assert.equal(mais, false);
  assert.deepEqual(itens.map((x) => x.acao), ['Vigia disparou', 'Bash'], 'leituras ficam fora por padrão');
  assert.equal(a.listar({ leituras: true }).itens.length, 3);
  assert.equal(itens[0].sozinha, true, 'vigia = sem você pedir');
  assert.equal(itens[1].sozinha, false, 'você pediu e aprovou');
  // categoria/gatilho/resultado desconhecidos viram valores seguros
  const x = a.registrar({ cat: 'xyz', gatilho: 'hacker', resultado: 'talvez', acao: 'A'.repeat(200) });
  assert.equal(x.cat, 'outro');
  assert.equal(x.gatilho, 'sistema');
  assert.equal(x.resultado, 'info');
  assert.ok(x.acao.length <= 80);
  a.encerrar();
});

test('listar: filtros de modo, categoria, resultado, gatilho, conversa, busca sem acento, período e cursor', async () => {
  const { Auditoria } = await carregar();
  const dir = tmp();
  let agora = Date.now() - 10 * HORA;
  const a = new Auditoria({ dir, agora: () => agora });
  const r = (d) => { agora += 60e3; return a.registrar(d); };
  r({ cat: 'comando', acao: 'Bash', resumo: 'npm test', resultado: 'ok', gatilho: 'voce', permissao: 'automatica', ator: { tipo: 'conversa', id: 'c1', nome: 'Projeto' } });
  r({ cat: 'comando', acao: 'Bash', resumo: 'git push', resultado: 'erro', gatilho: 'voce', permissao: 'aprovada', ator: { tipo: 'conversa', id: 'c1', nome: 'Projeto' } });
  r({ cat: 'arquivo', acao: 'Edit', resumo: 'configuração.json', resultado: 'ok', gatilho: 'vigia', permissao: 'automatica', ator: { tipo: 'agente', id: 'f1', nome: 'filho', pai: 'c1' } });
  r({ cat: 'push', acao: 'Mandou notificação', resultado: 'ok', gatilho: 'sistema' });
  r({ cat: 'comando', acao: 'Bash', resumo: 'rm -rf build', resultado: 'negado', gatilho: 'voce', permissao: 'negada', ator: { tipo: 'conversa', id: 'c2', nome: 'Outro' } });

  assert.deepEqual(a.listar({ modo: 'sozinha' }).itens.map((x) => x.resumo), ['', 'configuração.json', 'npm test']);
  assert.deepEqual(a.listar({ modo: 'propria' }).itens.map((x) => x.cat), ['push', 'arquivo']);
  assert.equal(a.listar({ cats: 'comando' }).itens.length, 3);
  assert.equal(a.listar({ cats: ['arquivo', 'push'] }).itens.length, 2);
  assert.equal(a.listar({ resultado: 'erro' }).itens[0].resumo, 'git push');
  assert.equal(a.listar({ gatilho: 'vigia' }).itens.length, 1);
  assert.equal(a.listar({ conversa: 'c1' }).itens.length, 3, 'inclui o agente filho');
  assert.equal(a.listar({ q: 'CONFIGURACAO' }).itens.length, 1, 'busca ignora acento e caixa');
  assert.equal(a.listar({ desde: agora - 2.5 * 60e3 }).itens.length, 3);

  // paginação: 2 por vez, sem repetir nem pular
  const vistos = [];
  let antes;
  for (let i = 0; i < 5; i++) {
    const p = a.listar({ limite: 2, antes });
    vistos.push(...p.itens.map((x) => x.id));
    if (!p.mais) break;
    antes = p.cursor;
  }
  assert.equal(vistos.length, 5);
  assert.equal(new Set(vistos).size, 5);

  const res = a.resumo({ horas: 24 });
  assert.equal(res.total, 5);
  assert.equal(res.sozinha, 3);
  assert.equal(res.propria, 2);
  assert.equal(res.erros, 1);
  assert.equal(res.negadas, 1);
  assert.equal(res.porCat.comando, 3);
  a.encerrar();
});

test('mesmo milissegundo: o cursor não perde itens', async () => {
  const { Auditoria } = await carregar();
  const a = new Auditoria({ dir: tmp(), agora: () => 1_800_000_000_000 });
  for (let i = 0; i < 7; i++) a.registrar({ cat: 'comando', acao: `a${i}`, gatilho: 'vigia' });
  const ids = [];
  let antes;
  for (;;) {
    const p = a.listar({ limite: 3, antes });
    ids.push(...p.itens.map((x) => x.id));
    if (!p.mais) break;
    antes = p.cursor;
  }
  assert.equal(new Set(ids).size, 7);
  a.encerrar();
});

test('retenção: arquivos mais velhos que o prazo são apagados', async () => {
  const { Auditoria } = await carregar();
  const dir = tmp();
  fs.writeFileSync(path.join(dir, '2020-01-01.jsonl'), '{}\n');
  fs.writeFileSync(path.join(dir, 'nao-mexer.txt'), 'x');
  const a = new Auditoria({ dir, dias: 30 });
  a.registrar({ cat: 'comando', acao: 'x' });
  assert.ok(!fs.existsSync(path.join(dir, '2020-01-01.jsonl')));
  assert.ok(fs.existsSync(path.join(dir, 'nao-mexer.txt')));
  assert.equal(a.listar().itens.length, 1);
  a.encerrar();
});

test('arquivo com linha quebrada ou pasta sem permissão não derruba nada', async () => {
  const { Auditoria } = await carregar();
  const dir = tmp();
  const a = new Auditoria({ dir });
  a.registrar({ cat: 'comando', acao: 'ok' });
  const arq = fs.readdirSync(dir)[0];
  fs.appendFileSync(path.join(dir, arq), '{quebrado\n');
  assert.equal(a.listar().itens.length, 1);
  const b = new Auditoria({ dir: path.join(dir, arq, 'nao-e-pasta') }); // caminho impossível
  assert.equal(b.registrar({ cat: 'comando', acao: 'x' }), null);
  assert.deepEqual(b.listar().itens, []);
  a.encerrar(); b.encerrar();
});

test('redigir: chaves, tokens e senhas não vão para o disco', async () => {
  const { Auditoria, redigir } = await carregar();
  const casos = [
    'curl -H "Authorization: Bearer abcdefghijklmnop123" https://api.x',
    'export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    'ANTHROPIC_API_KEY=sk-ant-api03-abcdefghijklmnopqrstuv',
    'mysql -u root --password=hunter22 db',
    'git clone https://tiago:segredo123@github.com/x/y',
    'aws AKIAABCDEFGHIJKLMNOP',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA\n-----END OPENSSH PRIVATE KEY-----',
  ];
  for (const c of casos) {
    const r = redigir(c);
    assert.match(r, /\[segredo\]|\[chave privada\]/, c);
    for (const s of ['abcdefghijklmnop123', 'ghp_abc', 'sk-ant-api03', 'hunter22', 'segredo123', 'AKIAABCDEFGH', 'AAAA']) assert.ok(!r.includes(s), `${s} vazou em ${r}`);
  }
  assert.equal(redigir('npm test -- --grep token'), 'npm test -- --grep token', 'palavra solta não é segredo');
  const dir = tmp();
  const a = new Auditoria({ dir });
  a.registrar({ cat: 'comando', acao: 'Bash', resumo: 'deploy', detalhe: 'TOKEN=abc123456789 ./deploy.sh', saida: 'usando sk-proj-abcdefghijklmnopqrst' });
  const bruto = fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8');
  assert.ok(!bruto.includes('abc123456789'));
  assert.ok(!bruto.includes('sk-proj-abcdefghijklmnopqrst'));
  a.encerrar();
});

test('classificarFerramenta: categorias, leituras e o que é sensível', async () => {
  const { classificarFerramenta: c } = await carregar();
  assert.deepEqual(c('Bash', 'ls -la'), { cat: 'comando', sensivel: undefined });
  assert.equal(c('Bash', 'git push origin main').sensivel !== undefined, true, 'push sai do computador');
  assert.equal(c('Bash', 'gh pr merge 12 --squash').sensivel !== undefined, true);
  assert.equal(c('Bash', 'rm -rf node_modules').sensivel, 'apaga ou reescreve');
  assert.equal(c('Bash', 'git reset --hard HEAD~1').sensivel, 'apaga ou reescreve');
  assert.equal(c('Edit').cat, 'arquivo');
  assert.deepEqual(c('Read'), { cat: 'leitura', rotina: true });
  assert.deepEqual(c('WebFetch'), { cat: 'web', rotina: true });
  assert.equal(c('Agent').cat, 'agente');
  assert.equal(c('mcp__claude-in-chrome__computer', 'left_click 10,20').sensivel, 'agiu numa página');
  assert.equal(c('mcp__claude-in-chrome__read_page').rotina, true);
  assert.equal(c('mcp__claude-in-chrome__navigate').rotina, false);
  assert.equal(c('mcp__dev-area-tela__pc_clicar').sensivel, 'mexeu no computador');
  assert.equal(c('mcp__dev-area-tela__pc_print').rotina, true);
  assert.equal(c('mcp__dev-area-tela__vigia_criar').cat, 'vigia');
  assert.equal(c('mcp__dev-area-tela__agente_listar').rotina, true);
  assert.equal(c('mcp__github__create_pr').cat, 'mcp');
  assert.equal(c('Qualquer').cat, 'outro');
});

test('observador: ferramenta sem pedir, aprovada, negada, decidida pela Taylor e interrompida', async () => {
  const { Auditoria } = await carregar();
  const a = new Auditoria({ dir: tmp() });
  const s = conversaFalsa();
  let t = Date.now() - HORA;
  const ev = (e) => a.observar(s, { t: (t += 1000), ...e });

  ev({ k: 'user', texto: 'roda os testes' });
  ev({ k: 'ferramenta', id: 't1', nome: 'Bash', rotulo: 'Bash', resumo: 'npm test', detalhe: 'npm test' });
  ev({ k: 'resultado', id: 't1', erro: false, resumo: '12 passed' });

  ev({ k: 'ferramenta', id: 't2', nome: 'Bash', rotulo: 'Bash', resumo: 'git push', detalhe: 'git push origin x' });
  ev({ k: 'permissao', id: 't2', ferramenta: 'Bash' });
  ev({ k: 'resposta', id: 't2', decisao: 'permitir' });
  ev({ k: 'resultado', id: 't2', erro: true, resumo: 'rejected' });

  ev({ k: 'ferramenta', id: 't3', nome: 'Write', rotulo: 'Write', resumo: 'a.txt' });
  ev({ k: 'permissao', id: 't3' });
  ev({ k: 'resposta', id: 't3', decisao: 'negar' });
  ev({ k: 'resultado', id: 't3', erro: true, resumo: 'negado' });

  ev({ k: 'ferramenta', id: 't4', nome: 'Edit', rotulo: 'Edit', resumo: 'b.txt' });
  ev({ k: 'permissao', id: 't4' });
  ev({ k: 'resposta', id: 't4', decisao: 'permitir', por: 'taylor' });
  ev({ k: 'resultado', id: 't4', erro: false });

  ev({ k: 'ferramenta', id: 't5', nome: 'Bash', rotulo: 'Bash', resumo: 'sleep 999' });
  ev({ k: 'ferramenta', id: 'oculta', nome: 'TodoWrite', tipo: 'oculta' });
  ev({ k: 'fim', ok: false, erro: 'parado' });

  const itens = a.listar({ leituras: true }).itens.reverse();
  assert.deepEqual(itens.map((x) => [x.resumo, x.permissao, x.resultado, x.sozinha]), [
    ['npm test', 'automatica', 'ok', true],
    ['git push', 'aprovada', 'erro', false],
    ['a.txt', 'negada', 'negado', false],
    ['b.txt', 'taylor', 'ok', true],
    ['sleep 999', 'automatica', 'interrompido', true],
  ]);
  assert.equal(itens[0].saida, '12 passed');
  assert.equal(itens[1].sensivel !== undefined, true, 'git push é sensível');
  assert.equal(itens[0].ator.nome, 'Conversa 1');
  assert.equal(itens[0].pasta, '/tmp/proj');
  assert.equal(itens[4].saida, 'parado');
  a.encerrar();
});

test('observador: mensagem automática vira item e o turno herda o gatilho', async () => {
  const { Auditoria } = await carregar();
  const a = new Auditoria({ dir: tmp() });
  const s = conversaFalsa({ id: 's2', titulo: '🔔 CI do PR 12' });
  let t = Date.now() - HORA;
  const observar = a.observar.bind(a);
  a.observar = (conv, e) => observar(conv, { t: (t += 1000), ...e });
  a.agora = () => t; // itens que não vêm de ferramenta usam o relógio da trilha
  a.observar(s, { k: 'user', texto: '🔔 Vigia "CI" disparou.\n\nfalhou', origem: 'vigia' });
  a.observar(s, { k: 'ferramenta', id: 'x', nome: 'Bash', rotulo: 'Bash', resumo: 'gh run view' });
  a.observar(s, { k: 'resultado', id: 'x' });
  a.observar(s, { k: 'user', texto: 'valeu' });
  a.observar(s, { k: 'ferramenta', id: 'y', nome: 'Bash', rotulo: 'Bash', resumo: 'ls' });
  a.observar(s, { k: 'resultado', id: 'y' });
  a.observar(s, { k: 'aviso', texto: '⏳ Limite da assinatura: continuo sozinha às 14:00', nivel: 'aviso' });
  a.observar(s, { k: 'user', texto: 'continue', origem: 'limite' });
  const itens = a.listar({ leituras: true }).itens.reverse();
  assert.deepEqual(itens.map((x) => [x.acao, x.gatilho]), [
    ['Acordou com um vigia', 'vigia'],
    ['Bash', 'vigia'],
    ['Bash', 'voce'],
    ['Parou no limite da assinatura', 'sistema'],
    ['Retomou sozinha após o limite', 'limite'],
  ]);
  assert.equal(itens[0].resumo, '🔔 Vigia "CI" disparou.');
  assert.equal(itens[0].ator.nome, '🔔 CI do PR 12');
  // agente filho e conversa que já existia (gatilho vem do histórico)
  const filho = conversaFalsa({ id: 'f', titulo: '🤖 revisor', pai: 's2' }, [{ k: 'user', texto: 'tarefa', origem: 'principal' }]);
  a.observar(filho, { k: 'ferramenta', id: 'z', nome: 'Read', rotulo: 'Read', resumo: 'a.js' });
  a.observar(filho, { k: 'resultado', id: 'z' });
  const z = a.listar({ leituras: true, conversa: 's2', cats: 'leitura' }).itens[0];
  assert.equal(z.gatilho, 'principal');
  assert.deepEqual(z.ator, { tipo: 'agente', id: 'f', nome: 'revisor', pai: 's2' });
  a.encerrar();
});

test('observador: subagente em segundo plano não é fechado pelo fim do turno; encerrar fecha o que sobrou', async () => {
  const { Auditoria } = await carregar();
  const a = new Auditoria({ dir: tmp() });
  const s = conversaFalsa({ id: 's3' });
  a.observar(s, { k: 'user', texto: 'oi' });
  a.observar(s, { k: 'ferramenta', id: 'p', pai: 'agent1', nome: 'Bash', rotulo: 'Bash', resumo: 'npm run build' });
  a.observar(s, { k: 'fim', ok: true });
  assert.equal(a.listar().itens.length, 0);
  a.observar(s, { k: 'resultado', id: 'p' });
  assert.equal(a.listar().itens[0].sub, true);
  a.observar(s, { k: 'ferramenta', id: 'q', nome: 'Bash', rotulo: 'Bash', resumo: 'npm start' });
  a.encerrar();
  const q = a.listar().itens.find((x) => x.resumo === 'npm start');
  assert.equal(q.resultado, 'interrompido');
  assert.equal(q.saida, 'a tela foi desligada');
});

test('observador nunca lança, nem com evento estranho', async () => {
  const { Auditoria } = await carregar();
  const a = new Auditoria({ dir: tmp() });
  a.observar(null, null);
  a.observar({ meta: {} }, { k: 'ferramenta' });
  a.observar({ meta: { id: 'x' }, eventos() { throw new Error('boom'); } }, { k: 'ferramenta', id: '1', nome: 'Bash' });
  a.observar({ meta: { id: 'x' } }, { k: 'resultado', id: 'nao-existe' });
  a.encerrar();
});

test('Sessoes de verdade: eventos do SDK e permissão respondida passam pela trilha', async () => {
  const { Auditoria } = await carregar();
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const dir = tmp('audit-sess-');
  const a = new Auditoria({ dir: path.join(dir, 'auditoria') });
  const g = new Sessoes({ dir: path.join(dir, 's'), pluginDir: path.join(__dirname, '..', 'plugin'), emitir: () => {} });
  g.observar = (s, ev) => a.observar(s, ev);
  const s = await g.criar({ pasta: dir, titulo: 'Teste' });
  s.registrar({ k: 'user', texto: '🔔 Vigia disparou', origem: 'vigia' });
  async function* sdk() {
    yield { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'npm test', description: 'testes' } }] } };
    yield { type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'ok 12', is_error: false }] } };
    yield { type: 'assistant', parent_tool_use_id: null, message: { content: [{ type: 'tool_use', id: 'tu2', name: 'Bash', input: { command: 'git push' } }] } };
  }
  await s.consumir(sdk());
  // a permissão do tu2: pedida pela tela e aprovada por você
  const p = s.pedirPermissao('Bash', { command: 'git push' }, { toolUseID: 'tu2' });
  s.responder('tu2', { decisao: 'permitir' });
  await p;
  async function* sdk2() {
    yield { type: 'user', parent_tool_use_id: null, message: { content: [{ type: 'tool_result', tool_use_id: 'tu2', content: 'remote rejected', is_error: true }] } };
  }
  await s.consumir(sdk2());
  const itens = a.listar({ conversa: s.meta.id }).itens;
  const linha = (x) => [x.acao, x.gatilho, x.permissao || '', x.resultado, x.detalhe || ''];
  assert.deepEqual(itens.map(linha).sort(), [
    ['Acordou com um vigia', 'vigia', '', 'info', '🔔 Vigia disparou'],
    ['Rodou', 'vigia', 'aprovada', 'erro', 'git push'],
    ['Rodou', 'vigia', 'automatica', 'ok', 'npm test'],
  ]);
  assert.equal(itens.find((x) => x.detalhe === 'git push').sensivel !== undefined, true);
  a.encerrar();
  g.encerrarTodas?.();
});

test('Vigias: disparo, merge e erro entram na trilha com o vigia como autor', async () => {
  const { Vigias } = await import('../plugin/app/vigias.mjs');
  const dir = tmp('audit-vig-');
  const itens = [];
  const disparos = [];
  const v = new Vigias({ arquivo: path.join(dir, 'vigias.json'), pluginDir: dir, emitir: () => {}, disparar: async (vg, r) => { disparos.push(r); }, auditar: (x) => itens.push(x) });
  try {
    await v.criar({ tipo: 'comando', quando: 'sucesso', alvo: { comando: 'echo pronto' }, titulo: 'Build ok', conversa: 'c9' });
    assert.equal(disparos.length, 1);
    const d = itens.find((x) => x.acao === 'Vigia disparou');
    assert.ok(d, JSON.stringify(itens));
    assert.equal(d.cat, 'vigia');
    assert.equal(d.gatilho, 'vigia');
    assert.deepEqual(d.ator, { tipo: 'vigia', id: 'c9', nome: 'Build ok' });
    assert.equal(d.vigia.titulo, 'Build ok');

    // disparo cuja conversa não aceita a mensagem: erro na trilha
    v.disparar = async () => { throw new Error('conversa sumiu'); };
    await v.criar({ tipo: 'comando', quando: 'falha', alvo: { comando: 'exit 3' }, titulo: 'Falhou' });
    const e = itens.find((x) => x.acao === 'Vigia disparou, mas não avisou a conversa');
    assert.equal(e.resultado, 'erro');
    assert.equal(e.saida, 'conversa sumiu');
  } finally {
    clearInterval(v.timer);
    v.encerrar();
  }
});

test('Push: cada envio de verdade vira item; o teste que você pede não', async () => {
  const { Push } = await import('../plugin/app/push.mjs');
  const push = new Push({ dir: tmp('audit-push-'), enviarHttp: async () => ({ status: 201 }) });
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const b64u = (b) => Buffer.from(b).toString('base64url');
  push.inscrever('a1', { endpoint: 'https://web.push.apple.com/X1', keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(crypto.randomBytes(16)) } });
  const enviados = [];
  push.aoEnviar = (x) => enviados.push(x);
  assert.equal(await push.notificar({ titulo: 'Taylor', corpo: 'terminei', tipo: 'turno' }), 1);
  await push.notificar({ titulo: 'Teste', corpo: 'x' }, { teste: true });
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].enviados, 1);
  assert.equal(enviados[0].evento.corpo, 'terminei');
  push.aoEnviar = () => { throw new Error('falha na trilha'); };
  assert.equal(await push.notificar({ titulo: 'T', corpo: 'de novo' }), 1, 'erro na trilha não derruba o envio');
});

// ---------------------------------------------------------------- servidor de verdade
const temSdk = fs.existsSync(path.join(APP, 'node_modules', '@anthropic-ai', 'claude-agent-sdk'));
const temDist = fs.existsSync(path.join(APP, 'tela-dist', '.next', 'required-server-files.json'));
function pedir(porta, caminho, { metodo = 'GET', headers = {}, corpo } = {}) {
  return new Promise((ok, falha) => {
    const r = http.request({ host: '127.0.0.1', port: porta, path: caminho, method: metodo, headers: { ...(corpo ? { 'content-type': 'application/json' } : {}), ...headers } }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, corpo: Buffer.concat(partes).toString('utf8') }));
    });
    r.on('error', falha);
    r.end(corpo ? JSON.stringify(corpo) : undefined);
  });
}

test('servidor: /api/auditoria mostra o vigia que disparou, filtra, pagina, exporta e exige o cookie', { skip: (!temSdk && 'rode npm install em plugin/app') || (!temDist && 'rode npm run build:tela') }, async () => {
  const home = tmp('audit-srv-');
  const porta = 4900 + Math.floor(Math.random() * 90);
  const srv = spawn(process.execPath, [path.join(APP, 'server.mjs')], { env: { ...process.env, DEV_AREA_HOME: home, DEV_AREA_PORTA: String(porta), DEV_AREA_SEM_NAVEGADOR: '1' }, stdio: 'ignore' });
  try {
    for (let i = 0; i < 80; i++) {
      try { if ((await pedir(porta, '/api/saude')).status === 200) break; } catch { /* subindo */ }
      await new Promise((r) => setTimeout(r, 150));
    }
    const token = fs.readFileSync(path.join(home, 'app', 'token'), 'utf8').trim();
    const H = { cookie: `devarea_${porta}=${token}` };
    assert.equal((await pedir(porta, '/api/auditoria')).status, 401, 'sem cookie não lê a trilha');

    const criado = await pedir(porta, '/api/vigias', { metodo: 'POST', headers: H, corpo: { tipo: 'comando', quando: 'sucesso', alvo: { comando: 'echo ok' }, titulo: 'Vigia de teste' } });
    assert.equal(criado.status, 200, criado.corpo);

    const r = await pedir(porta, '/api/auditoria?modo=sozinha', { headers: H });
    assert.equal(r.status, 200);
    const j = JSON.parse(r.corpo);
    const d = j.itens.find((x) => x.acao === 'Vigia disparou');
    assert.ok(d, r.corpo);
    assert.equal(d.vigia.titulo, 'Vigia de teste');
    assert.ok(j.resumo.sozinha >= 1);
    assert.equal(j.categorias.vigia, 'Vigias');
    assert.equal(j.gatilhos.voz, 'Voz (Olá Taylor)');
    assert.ok(fs.readdirSync(path.join(home, 'app', 'auditoria')).some((f) => f.endsWith('.jsonl')), 'grava no disco do app');

    const vazio = JSON.parse((await pedir(porta, '/api/auditoria?cats=pc', { headers: H })).corpo);
    assert.deepEqual(vazio.itens, []);
    const pag = JSON.parse((await pedir(porta, `/api/auditoria?antes=${encodeURIComponent(`${d.t}:${d.id}`)}`, { headers: H })).corpo);
    assert.ok(!pag.resumo, 'página seguinte não repete o resumo');
    assert.ok(!pag.itens.some((x) => x.id === d.id));

    const baixar = await pedir(porta, '/api/auditoria?baixar=1', { headers: H });
    assert.match(baixar.headers['content-disposition'], /attachment; filename="trilha-/);
    assert.ok(JSON.parse(baixar.corpo).itens.length >= 1);
    assert.equal((await pedir(porta, '/api/auditoria', { metodo: 'POST', headers: H, corpo: {} })).status, 404);

    const pagina = await pedir(porta, '/trilha', { headers: H });
    assert.equal(pagina.status, 200);
    assert.match(pagina.corpo, /_next\//);
  } finally { srv.kill(); }
});
