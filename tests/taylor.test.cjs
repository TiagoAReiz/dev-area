const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');

const FALSO = path.join(__dirname, 'fixtures', 'ouvinte-falso.mjs');
const cmd = (...args) => [process.execPath, FALSO, ...args];
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function ate(fn, ms = 4000) {
  const t = Date.now();
  while (Date.now() - t < ms) { if (fn()) return; await espera(20); }
  assert.fail('tempo esgotado');
}

test('repassa despertar/nome/parar e ignora linhas que não são JSON', async () => {
  const { Taylor } = await import('../plugin/app/taylor.mjs');
  const ev = [];
  const t = new Taylor({ comando: cmd('lixo', 'despertar', 'nome', 'parar'), aoDespertar: () => ev.push('despertar'), aoNome: () => ev.push('nome'), aoParar: () => ev.push('parar') });
  t.ligar();
  await ate(() => ev.length === 3);
  assert.deepEqual(ev, ['despertar', 'nome', 'parar']);
  assert.equal(t.estado().ouvindo, true);
  t.desligar();
  assert.equal(t.estado().ouvindo, false);
});

test('despertar repetido em menos de 15 s é ignorado', async () => {
  const { Taylor } = await import('../plugin/app/taylor.mjs');
  let n = 0; let nomes = 0;
  const t = new Taylor({ comando: cmd('despertar', 'despertar', 'nome'), aoDespertar: () => { n++; }, aoNome: () => { nomes++; } });
  t.ligar();
  await ate(() => nomes === 1);
  assert.equal(n, 1);
  t.desligar();
});

test('ouvinte que morre é religado com espera e desligar não religa', async () => {
  const { Taylor } = await import('../plugin/app/taylor.mjs');
  let nomes = 0;
  const t = new Taylor({ comando: cmd('nome', 'morrer'), aoNome: () => { nomes++; }, esperasMs: [30, 60, 90], log: () => {} });
  t.ligar();
  await ate(() => nomes >= 3);
  t.desligar();
  const vistos = nomes;
  await espera(300);
  assert.equal(nomes, vistos);
});

test('sem instalação, ligar() não sobe nada', async () => {
  const { Taylor } = await import('../plugin/app/taylor.mjs');
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'taylor-'));
  const t = new Taylor({ area });
  t.ligar();
  assert.equal(t.proc, null);
  assert.deepEqual(t.estado(), { instalada: false, ouvindo: false, erro: null });
});

test('ouvinte.py segue o contrato', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'app', 'voz', 'ouvinte.py'), 'utf8');
  assert.match(src, /json\.dumps\(GRAMATICA, ensure_ascii=False\)/);
  for (const g of ['olá taylor', 'oi taylor', 'taylor para', '"taylor"', '[unk]']) assert.ok(src.includes(g), g);
  for (const e of ['despertar', 'parar', 'nome', '"pronto"', '"erro"']) assert.ok(src.includes(e), e);
  assert.match(src, /sys\.exit\(1\)/);
});
