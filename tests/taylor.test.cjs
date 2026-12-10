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
  for (const g of ['olá taylor', 'oi taylor', 'taylor para', '"taylor"', '"escuta"', '[unk]']) assert.ok(src.includes(g), g);
  for (const e of ['despertar', 'parar', 'nome', '"pronto"', '"erro"']) assert.ok(src.includes(e), e);
  assert.match(src, /sys\.exit\(1\)/);
  // toda função chamada no nível do módulo precisa existir (a 0.27.4 perdeu a saida() e o ouvinte caía ao subir)
  for (const f of ['saida', 'evento', 'certeza', 'main']) assert.match(src, new RegExp(`^def ${f}\\(`, 'm'), `falta def ${f}`);
});

test('ouvinte.py roda de verdade quando o venv da Taylor existe', { skip: !fs.existsSync(path.join(require('node:os').homedir(), '.dev-area', 'voz', 'taylor', '.venv')) }, () => {
  const { execFileSync } = require('node:child_process');
  const py = path.join(require('node:os').homedir(), '.dev-area', 'voz', 'taylor', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const arq = path.join(__dirname, '..', 'plugin', 'app', 'voz', 'ouvinte.py');
  const codigo = `import importlib.util as u, json; s=u.spec_from_file_location('o', r'${arq}'); o=u.module_from_spec(s); s.loader.exec_module(o)
R=lambda *p: {'result':[{'word':w,'conf':c} for w,c in p]}
print(json.dumps([o.evento('', R(('olá',0.74),('taylor',1.0))), o.evento('', R(('taylor',0.95),('[unk]',0.9))), o.evento('', R(('taylor',0.9),('para',1))), o.evento('', R(('taylor',0.5))), o.evento('', R(('taylor',0.4))), o.evento('', R(('olá',0.9),('taylor',0.6))), o.certeza(R(('taylor',0.6234))), o.evento('', R(('escuta',1.0))), o.evento('', R(('escuta',0.5))), o.evento('', R(('taylor',0.3),('escuta',0.95))), o.certeza(R(('escuta',0.97)))]))
o.saida({'ok': True})`;
  const out = execFileSync(py, ['-I', '-c', codigo], { encoding: 'utf8' }).trim().split(/\r?\n/);
  assert.deepEqual(JSON.parse(out[0]), ['despertar', 'nome', 'parar', 'nome', null, 'nome', 0.623, 'nome', null, 'nome', 0.97]);
  assert.deepEqual(JSON.parse(out[1]), { ok: true });
});
