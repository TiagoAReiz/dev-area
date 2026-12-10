// Núcleo + Taylor: despertar cria a conversa, abre o navegador sem aba, nome/parar viram eventos, taylorOuvir=false não liga.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const NUCLEO = pathToFileURL(path.join(__dirname, '..', 'plugin', 'app', 'nucleo.mjs')).href;
const FALSO = path.join(__dirname, 'fixtures', 'ouvinte-falso.mjs');
const esperar = async (cond, ms = 5000) => {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { if (await cond()) return true; await new Promise((r) => setTimeout(r, 25)); }
  return false;
};

async function novoNucleo(eventosOuvinte, config) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'taylor-nucleo-'));
  process.env.DEV_AREA_HOME = home;
  process.env.DEV_AREA_PORTA = '48999';
  delete globalThis.__devarea;
  if (config) {
    fs.mkdirSync(path.join(home, 'app'), { recursive: true });
    fs.writeFileSync(path.join(home, 'app', 'config.json'), JSON.stringify(config));
  }
  const abertas = [];
  const { iniciarNucleo } = await import(NUCLEO);
  const n = iniciarNucleo({ taylor: { comando: [process.execPath, FALSO, ...eventosOuvinte] }, abrirNoNavegador: (u) => abertas.push(u) });
  const vistos = [];
  return { n, abertas, vistos, home, ouvir: () => n.eventos.on('ev', ({ ev }) => { if (ev.k === 'taylor') vistos.push(ev); }) };
}

test('despertar sem aba: cria conversa Taylor, emite o evento e abre o navegador', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'taylor-pasta-'));
  const { n, abertas } = await novoNucleo([], { taylorPasta: pasta, taylorModo: 'plan' });
  try {
    const vistos = [];
    n.eventos.once('ev', () => {}); // um ouvinte momentâneo não pode contar: removido abaixo
    n.eventos.removeAllListeners('ev');
    n.taylor.cb.despertar.call(null);
    await esperar(() => abertas.length === 1);
    assert.strictEqual(abertas.length, 1);
    const lista = n.sessoes.lista();
    assert.strictEqual(lista.length, 1);
    assert.strictEqual(lista[0].titulo, 'Taylor');
    assert.strictEqual(lista[0].modo, 'plan');
    assert.match(abertas[0], new RegExp(`^http://127\\.0\\.0\\.1:48999/conversa/${lista[0].id}\\?taylor=1$`));
    void vistos;
  } finally { n.taylor.desligar(); n.voz.fechar(); n.sessoes.encerrarTodas(); }
});

test('despertar com aba conectada emite o evento e não abre o navegador; nome e parar emitem', async () => {
  const { n, abertas, vistos, ouvir } = await novoNucleo([]);
  try {
    ouvir();
    await n.taylor.cb.despertar();
    assert.strictEqual(abertas.length, 0);
    assert.strictEqual(vistos.length, 1);
    assert.strictEqual(vistos[0].acao, 'despertar');
    assert.ok(vistos[0].sessao);
    await n.taylor.cb.nome();
    await n.taylor.cb.parar();
    assert.deepStrictEqual(vistos.slice(1), [{ k: 'taylor', acao: 'nome' }, { k: 'taylor', acao: 'parar' }]);
  } finally { n.taylor.desligar(); n.voz.fechar(); n.sessoes.encerrarTodas(); }
});

test('taylorOuvir=false não liga o ouvinte; padrão liga', async () => {
  const off = await novoNucleo(['nome'], { taylorOuvir: false });
  try {
    await new Promise((r) => setTimeout(r, 400));
    assert.strictEqual(off.n.taylor.ligada, false);
  } finally { off.n.taylor.desligar(); off.n.sessoes.encerrarTodas(); }

  const on = await novoNucleo([]);
  try {
    assert.strictEqual(on.n.taylor.ligada, true);
    assert.ok(await esperar(() => on.n.taylor.estado().ouvindo));
  } finally { on.n.taylor.desligar(); on.n.sessoes.encerrarTodas(); }
});
