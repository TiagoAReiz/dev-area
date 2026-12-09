const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');

const carregar = () => import('../plugin/app/orquestrador.mjs');
const RAIZ = 'C:/proj/wt';

test('foraDaWorktree: escrita', async () => {
  const { foraDaWorktree } = await carregar();
  assert.strictEqual(foraDaWorktree('Write', { file_path: 'C:\\proj\\wt\\a.txt' }, RAIZ), null);
  assert.strictEqual(foraDaWorktree('Write', { file_path: 'c:/PROJ/wt/sub/a.txt' }, RAIZ), null);
  assert.strictEqual(foraDaWorktree('Edit', { file_path: 'src/a.js' }, RAIZ), null);
  assert.match(foraDaWorktree('Write', { file_path: 'D:/outro/a.txt' }, RAIZ), /^escreve fora da worktree: /);
  assert.match(foraDaWorktree('Write', { file_path: 'C:/proj/wt2/a.txt' }, RAIZ), /fora da worktree/);
  assert.match(foraDaWorktree('Edit', { file_path: '../x.js' }, RAIZ), /fora da worktree/);
  assert.match(foraDaWorktree('NotebookEdit', { notebook_path: 'C:/outro/n.ipynb' }, RAIZ), /fora da worktree/);
  assert.strictEqual(foraDaWorktree('Read', { file_path: 'C:/outro/a' }, RAIZ), null);
});

test('foraDaWorktree: Bash', async () => {
  const { foraDaWorktree } = await carregar();
  assert.strictEqual(foraDaWorktree('Bash', { command: 'git push origin x' }, RAIZ), 'git push');
  assert.strictEqual(foraDaWorktree('Bash', { command: 'gh pr create --fill' }, RAIZ), 'ação no GitHub');
  assert.match(foraDaWorktree('Bash', { command: 'cat C:/outro/a.txt' }, RAIZ), /^mexe fora da worktree: /);
  assert.match(foraDaWorktree('Bash', { command: 'ls /c/outro' }, RAIZ), /^mexe fora da worktree: /);
  assert.strictEqual(foraDaWorktree('Bash', { command: 'ls C:/proj/wt/src && ls /c/proj/wt' }, RAIZ), null);
  assert.strictEqual(foraDaWorktree('Bash', { command: `cat ${path.join(os.tmpdir(), 'x.txt')}` }, RAIZ), null);
  assert.strictEqual(foraDaWorktree('Bash', { command: 'npm test' }, RAIZ), null);
});

test('relatorioDoTurno', async () => {
  const { relatorioDoTurno } = await carregar();
  const evs = [
    { k: 'user', texto: 'a' }, { k: 'texto', texto: 'velho' },
    { k: 'user', texto: 'b' }, { k: 'texto', texto: 'meio' }, { k: 'ferramenta' }, { k: 'texto', texto: 'abcdefghij' },
  ];
  assert.strictEqual(relatorioDoTurno(evs), 'abcdefghij');
  assert.strictEqual(relatorioDoTurno(evs, 4), 'abcd…');
  assert.strictEqual(relatorioDoTurno([{ k: 'user' }]), '');
});

function montar(over = {}) {
  const criadas = [];
  const filho = (id, pai) => ({
    meta: { id, pai, status: 'pronta', titulo: '🤖 t', modelo: 'sonnet', pasta: 'P', agente: { relatorio: 'ok' } },
    enviado: [], enviar(m) { this.enviado.push(m); }, mudar(p) { Object.assign(this.meta, p); },
    pendentes: new Map(), eventos: () => [], responder() {}, async parar() {},
  });
  const filhos = { meu: filho('f1', 'p1'), outro: filho('f2', 'p2') };
  const g = {
    ativosDe: () => 0, filhos: () => [filhos.meu], proximoDaFila() { this.fila = true; },
    pegar: (id) => (id === 'f1' ? filhos.meu : id === 'f2' ? filhos.outro : null),
    async criar(o) { criadas.push(o); return filho('novo', o.pai); },
    ...over,
  };
  const sessao = { meta: { id: 'p1', pasta: 'C:/base' }, g };
  return { sessao, g, criadas, filhos };
}

test('ferramentasDeOrquestrador: nomes', async () => {
  const { ferramentasDeOrquestrador } = await carregar();
  const t = ferramentasDeOrquestrador({ sessao: montar().sessao });
  assert.deepStrictEqual(t.map((x) => x.name), ['agente_criar', 'agente_listar', 'agente_mensagem', 'agente_detalhes', 'agente_responder', 'agente_parar']);
});

test('agente_criar: cria, enfileira', async () => {
  const { ferramentasDeOrquestrador } = await carregar();
  const m = montar();
  const f = Object.fromEntries(ferramentasDeOrquestrador({ sessao: m.sessao }).map((t) => [t.name, t.handler]));
  const r = await f.agente_criar({ tarefa: 'faz', titulo: 'x' });
  assert.match(r.content[0].text, /Agente \[novo\] criado/);
  assert.strictEqual(m.criadas[0].pai, 'p1');
  assert.strictEqual(m.criadas[0].modo, 'bypassPermissions');
  assert.strictEqual(m.criadas[0].pasta, 'C:/base');

  const q = montar({ ativosDe: () => 4 });
  const f2 = Object.fromEntries(ferramentasDeOrquestrador({ sessao: q.sessao }).map((t) => [t.name, t.handler]));
  const r2 = await f2.agente_criar({ tarefa: 'faz', titulo: 'x' });
  assert.match(r2.content[0].text, /na fila/);
});

test('agente_mensagem/responder recusam id de outro pai', async () => {
  const { ferramentasDeOrquestrador } = await carregar();
  const m = montar();
  const f = Object.fromEntries(ferramentasDeOrquestrador({ sessao: m.sessao }).map((t) => [t.name, t.handler]));
  const a = await f.agente_mensagem({ id: 'f2', texto: 'oi' });
  assert.ok(a.isError);
  assert.match(a.content[0].text, /id desconhecido/);
  const b = await f.agente_responder({ id: 'f2', pedido: 'x', decisao: 'permitir' });
  assert.ok(b.isError);
  const c = await f.agente_mensagem({ id: 'f1', texto: 'oi' });
  assert.ok(!c.isError);
  assert.strictEqual(m.filhos.meu.enviado[0].origem, 'principal');
});

// ---- sessões filhas (Sessoes real em pasta temporária, sem subir o Claude) ----
async function montarSessoes() {
  const fs = require('node:fs');
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-ses-'));
  const g = new Sessoes({ dir: path.join(tmp, 's'), pluginDir: tmp, emitir: () => {} });
  const pai = await g.criar({ pasta: tmp });
  pai.enviado = [];
  pai.enviar = (m) => pai.enviado.push(m);
  const filho = async (extra = {}) => {
    const f = await g.criar({ pasta: tmp, titulo: '🤖 teste', pai: pai.meta.id, tarefa: 'fazer x', ...extra });
    f.enviado = [];
    f.enviar = (m) => { f.enviado.push(m); f.mudar({ status: 'trabalhando' }); };
    return f;
  };
  return { g, pai, filho };
}

test('criar com pai: meta, publica, filhos e ativosDe', async () => {
  const { g, pai, filho } = await montarSessoes();
  const f = await filho();
  assert.strictEqual(f.meta.pai, pai.meta.id);
  assert.deepStrictEqual(f.meta.agente, { tarefa: 'fazer x', relatorio: '', fim: null });
  assert.strictEqual(f.publica().pai, pai.meta.id);
  assert.strictEqual(f.publica().agente.tarefa, 'fazer x');
  assert.strictEqual(pai.publica().pai, null);
  assert.deepStrictEqual(g.filhos(pai.meta.id).map((s) => s.meta.id), [f.meta.id]);
  assert.strictEqual(g.ativosDe(pai.meta.id), 0);
  f.mudar({ status: 'esperando' });
  assert.strictEqual(g.ativosDe(pai.meta.id), 1);
});

test('proximoDaFila respeita o limite de 4 ativos', async () => {
  const { g, pai, filho } = await montarSessoes();
  const ativos = [];
  for (let i = 0; i < 3; i++) { const a = await filho(); a.mudar({ status: 'trabalhando' }); ativos.push(a); }
  const f1 = await filho({ tarefa: 'primeira' }); f1.mudar({ status: 'fila', criada: 1 });
  const f2 = await filho({ tarefa: 'segunda' }); f2.mudar({ status: 'fila', criada: 2 });
  f1.meta.criada = 1; f2.meta.criada = 2;
  g.proximoDaFila(pai.meta.id);
  assert.strictEqual(f1.enviado.length, 1);
  assert.strictEqual(f1.enviado[0].texto, 'primeira');
  assert.strictEqual(f1.enviado[0].origem, 'principal');
  assert.strictEqual(f2.enviado.length, 0);
  assert.strictEqual(g.ativosDe(pai.meta.id), 4);
});

test('reportarAoPrincipal grava o relatório e avisa o pai', async () => {
  const { g, pai, filho } = await montarSessoes();
  const f = await filho();
  f.registrar({ k: 'user', texto: 'fazer x' });
  f.registrar({ k: 'texto', texto: 'Feito: tudo' });
  f.reportarAoPrincipal(true);
  assert.strictEqual(f.meta.agente.relatorio, 'Feito: tudo');
  assert.ok(f.meta.agente.fim);
  assert.strictEqual(pai.enviado.length, 1);
  assert.strictEqual(pai.enviado[0].origem, 'agente');
  assert.match(pai.enviado[0].conteudo[0].text, /Feito: tudo/);
  assert.match(pai.enviado[0].texto, /terminou/);
  f.reportarAoPrincipal(false);
  assert.match(pai.enviado[1].texto, /falhou/);
});

test('pedirAoPrincipal cria a pendência e responder libera', async () => {
  const { pai, filho } = await montarSessoes();
  const f = await filho();
  const p = f.pedirAoPrincipal('Write', { file_path: 'D:/x.txt' }, 'escreve fora da worktree: D:/x.txt', { toolUseID: 'ped1' });
  assert.ok(f.pendentes.has('ped1'));
  assert.match(pai.enviado[0].conteudo[0].text, /pedido "ped1"/);
  assert.match(pai.enviado[0].conteudo[0].text, new RegExp(`id "${f.meta.id}"`));
  f.responder('ped1', { decisao: 'permitir' });
  assert.strictEqual((await p).behavior, 'allow');
});
