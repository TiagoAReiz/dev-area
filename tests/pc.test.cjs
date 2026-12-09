const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FALSA = path.join(__dirname, 'fixtures', 'ponte-falsa.mjs');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function nova(opcoes = {}) {
  const { PontePc } = await import('../plugin/app/pc.mjs');
  return new PontePc({ comando: ['node', FALSA], ...opcoes });
}

test('enviar resolve r (ignorando ruído no stdout)', async () => {
  const p = await nova();
  try {
    assert.equal(p.viva, false);
    assert.equal(await p.enviar('ping'), 'pong');
    assert.equal(p.viva, true);
    const r = await p.enviar('eco', { a: 1 });
    assert.equal(r.a, 1);
    assert.equal(r.cmd, 'eco');
  } finally { p.fechar(); }
});

test('ok:false rejeita com a mensagem', async () => {
  const p = await nova();
  try {
    await assert.rejects(p.enviar('erro', { msg: 'deu ruim' }), { message: 'deu ruim' });
    assert.equal(await p.enviar('ping'), 'pong'); // a ponte segue de pé
  } finally { p.fechar(); }
});

test('fila serializa envios concorrentes na ordem', async () => {
  const p = await nova();
  try {
    const ordem = [];
    const marca = (n) => (r) => { ordem.push(n); return r; };
    const rs = await Promise.all([
      p.enviar('demora', { ms: 150 }).then(marca(1)),
      p.enviar('demora', { ms: 50 }).then(marca(2)),
      p.enviar('demora', { ms: 0 }).then(marca(3)),
    ]);
    assert.deepEqual(rs, [150, 50, 0]);
    assert.deepEqual(ordem, [1, 2, 3]);
  } finally { p.fechar(); }
});

test('timeout mata a ponte e rejeita; o próximo enviar sobe outra', async () => {
  const p = await nova({ timeoutMs: 300 });
  try {
    const pid = (await p.enviar('eco')).pid;
    await assert.rejects(p.enviar('demora', { ms: 5000 }), /não respondeu/);
    assert.equal(p.viva, false);
    const pid2 = (await p.enviar('eco')).pid;
    assert.notEqual(pid2, pid);
  } finally { p.fechar(); }
});

test('processo que morre rejeita o pendente e o próximo enviar sobe outro', async () => {
  const p = await nova();
  try {
    const pid = (await p.enviar('eco')).pid;
    await assert.rejects(p.enviar('morrer'), /encerrou/);
    assert.equal(p.viva, false);
    const pid2 = (await p.enviar('eco')).pid;
    assert.notEqual(pid2, pid);
  } finally { p.fechar(); }
});

test('fechar rejeita pendentes e mata o processo', async () => {
  const p = await nova();
  const pid = (await p.enviar('eco')).pid;
  const a = p.enviar('demora', { ms: 5000 });
  const b = p.enviar('ping'); // ainda na fila
  await esperar(50);
  p.fechar();
  await assert.rejects(a, /ponte do PC fechada/);
  await assert.rejects(b, /ponte do PC fechada/);
  assert.equal(p.viva, false);
  await esperar(300);
  assert.equal(vivo(pid), false);
  // depois de fechada ainda dá para usar (sobe outra)
  try { assert.equal(await p.enviar('ping'), 'pong'); } finally { p.fechar(); }
});

test('ocioso fecha sozinho', async () => {
  const p = await nova({ ociosoMs: 150 });
  try {
    const pid = (await p.enviar('eco')).pid;
    assert.equal(p.viva, true);
    await esperar(500);
    assert.equal(p.viva, false);
    assert.equal(vivo(pid), false);
    assert.equal(await p.enviar('ping'), 'pong');
  } finally { p.fechar(); }
});

test('comando que não existe: a ponte não iniciou', async () => {
  const { PontePc } = await import('../plugin/app/pc.mjs');
  const p = new PontePc({ comando: ['comando-que-nao-existe-xyz'] });
  await assert.rejects(p.enviar('ping'), /não iniciou/);
  p.fechar();
});

test('paraTela: escala, origem e limites', async () => {
  const { paraTela } = await import('../plugin/app/pc.mjs');
  const print = { largura: 1280, altura: 720, escala: 1.5, x0: -1920, y0: 100 };
  assert.deepEqual(paraTela(print, 100, 200), { x: -1770, y: 400 });
  assert.deepEqual(paraTela(print, 0, 0), { x: -1920, y: 100 });
  assert.deepEqual(paraTela({ ...print, escala: 1.25, x0: 0, y0: 0 }, 3, 3), { x: 4, y: 4 });
  assert.throws(() => paraTela(null, 1, 1), /tire um pc_print antes de usar coordenadas/);
  assert.throws(() => paraTela(undefined, 1, 1), /tire um pc_print/);
  assert.throws(() => paraTela(print, 1280, 10), /coordenada fora do print \(1280x720\)/);
  assert.throws(() => paraTela(print, 10, 720), /fora do print/);
  assert.throws(() => paraTela(print, -1, 10), /fora do print/);
});

test('pcDisponivel e comandoPadrao respeitam DEV_AREA_PC_PONTE', async () => {
  const { pcDisponivel, comandoPadrao } = await import('../plugin/app/pc.mjs');
  const antes = process.env.DEV_AREA_PC_PONTE;
  try {
    delete process.env.DEV_AREA_PC_PONTE;
    assert.equal(pcDisponivel(), process.platform === 'win32');
    assert.match(comandoPadrao().join(' '), /ponte\.ps1$/);
    process.env.DEV_AREA_PC_PONTE = JSON.stringify(['node', 'x.mjs']);
    assert.equal(pcDisponivel(), true);
    assert.deepEqual(comandoPadrao(), ['node', 'x.mjs']);
  } finally {
    if (antes === undefined) delete process.env.DEV_AREA_PC_PONTE; else process.env.DEV_AREA_PC_PONTE = antes;
  }
});

test('LogPc grava acoes.jsonl e gera caminhos de print distintos', async () => {
  const { LogPc } = await import('../plugin/app/pc.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-log-'));
  try {
    const log = new LogPc(path.join(dir, 'pc'));
    const a = log.caminhoPrint('c1');
    const b = log.caminhoPrint('c1');
    assert.notEqual(a, b);
    assert.match(path.basename(a), /^\d+-\d+\.png$/);
    assert.equal(fs.existsSync(path.dirname(a)), true);
    assert.equal(path.dirname(a), path.join(dir, 'pc', 'c1'));
    log.registrar('c1', { acao: 'pc_clicar', args: { x: 1 }, ok: true, print: a });
    log.registrar('c1', { acao: 'pc_tecla', args: { combo: 'enter' }, ok: false, erro: 'x' });
    const linhas = fs.readFileSync(path.join(dir, 'pc', 'c1', 'acoes.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(linhas.length, 2);
    assert.equal(linhas[0].acao, 'pc_clicar');
    assert.equal(linhas[0].print, a);
    assert.ok(linhas[0].t);
    assert.equal(linhas[1].erro, 'x');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
