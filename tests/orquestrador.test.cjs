const test = require('node:test');
const assert = require('node:assert');
const os = require('node:os');
const path = require('node:path');

const carregar = () => import('../plugin/app/orquestrador.mjs');
const RAIZ = 'C:/proj/wt';

test('saiDoComputador: escrita e caminhos fora da worktree ficam liberados', async () => {
  const { saiDoComputador, foraDaWorktree } = await carregar();
  assert.strictEqual(foraDaWorktree, saiDoComputador);
  assert.strictEqual(saiDoComputador('Write', { file_path: 'D:/outro/a.txt' }), null);
  assert.strictEqual(saiDoComputador('Edit', { file_path: '../x.js' }), null);
  assert.strictEqual(saiDoComputador('NotebookEdit', { notebook_path: 'C:/outro/n.ipynb' }), null);
  assert.strictEqual(saiDoComputador('Bash', { command: 'cat C:/outro/a.txt' }), null);
  assert.strictEqual(saiDoComputador('Bash', { command: 'ls /c/outro && rm -rf /c/tmp/x' }), null);
  assert.strictEqual(saiDoComputador('Bash', { command: 'npm test' }), null);
  assert.strictEqual(saiDoComputador('Bash', {}), null);
});

test('saiDoComputador: git push e escrita no GitHub', async () => {
  const { saiDoComputador } = await carregar();
  assert.strictEqual(saiDoComputador('Bash', { command: 'git push origin x' }), 'git push');
  assert.strictEqual(saiDoComputador('Bash', { command: 'git add . && git commit -m a && git push' }), 'git push');
  for (const c of ['gh pr create --fill', 'gh pr merge 3', 'gh pr comment 3 -b oi', 'gh issue create -t a', 'gh release create v1', 'gh repo delete x']) {
    assert.strictEqual(saiDoComputador('Bash', { command: c }), 'ação no GitHub', c);
  }
  for (const c of ['gh api repos/a/b/issues -f title=x', 'gh api -X POST repos/a/b', 'gh api --method=PATCH x', 'gh api graphql -F q=1', 'gh api x --input body.json', 'gh api -XDELETE x']) {
    assert.strictEqual(saiDoComputador('Bash', { command: c }), 'ação no GitHub', c);
  }
});

test('saiDoComputador: leitura no GitHub passa livre', async () => {
  const { saiDoComputador } = await carregar();
  for (const c of ['gh pr view 3', 'gh pr list', 'gh pr checks 3', 'gh issue view 1', 'gh run view 9', 'gh api repos/a/b/pulls', 'gh api -X GET repos/a/b -f state=open', 'gh api repos/a/b --jq .name', 'git log && git status']) {
    assert.strictEqual(saiDoComputador('Bash', { command: c }), null, c);
  }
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
  assert.deepStrictEqual(t.map((x) => x.name), ['agente_criar', 'agente_listar', 'agente_mensagem', 'agente_detalhes', 'agente_responder', 'agente_parar', 'conversas_listar', 'conversa_ler', 'agente_adotar']);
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

test('agente_criar: opus com a janela de 5 h no teto pede confirmação; sonnet e confirmado passam', async () => {
  const { ferramentasDeOrquestrador } = await carregar();
  const m = montar({ pctCincoHoras: () => 93, config: () => ({}) });
  const f = Object.fromEntries(ferramentasDeOrquestrador({ sessao: m.sessao }).map((t) => [t.name, t.handler]));
  const r = await f.agente_criar({ tarefa: 'arquitetura', titulo: 'pesado', modelo: 'opus' });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /93%.*confirmado=true/s);
  assert.equal(m.criadas.length, 0, 'não criou o agente');
  const ok = await f.agente_criar({ tarefa: 'x', titulo: 'ok', modelo: 'sonnet' });
  assert.match(ok.content[0].text, /criado/);
  const conf = await f.agente_criar({ tarefa: 'x', titulo: 'conf', modelo: 'opus', confirmado: true });
  assert.match(conf.content[0].text, /criado/);
  assert.equal(m.criadas.at(-1).modelo, 'opus');
  // abaixo do teto (ou sem leitura): opus passa direto
  const baixo = montar({ pctCincoHoras: () => 40, config: () => ({}) });
  const f2 = Object.fromEntries(ferramentasDeOrquestrador({ sessao: baixo.sessao }).map((t) => [t.name, t.handler]));
  assert.match((await f2.agente_criar({ tarefa: 'x', titulo: 'y', modelo: 'opus' })).content[0].text, /criado/);
  // teto configurado mais baixo
  const teto = montar({ pctCincoHoras: () => 60, config: () => ({ tetoOpus: 50 }) });
  const f3 = Object.fromEntries(ferramentasDeOrquestrador({ sessao: teto.sessao }).map((t) => [t.name, t.handler]));
  assert.ok((await f3.agente_criar({ tarefa: 'x', titulo: 'y', modelo: 'opus' })).isError);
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

test('canUseTool de agente manda a permissão ao principal, menos AskUserQuestion', async () => {
  const { pai, filho } = await montarSessoes();
  const f = await filho();
  const p = f.decidirPermissao('Bash', { command: 'npm test' }, { toolUseID: 'perm1' });
  assert.ok(f.pendentes.has('perm1'));
  assert.strictEqual(pai.enviado.length, 1);
  assert.match(pai.enviado[0].conteudo[0].text, /pedido "perm1"/);
  assert.match(pai.enviado[0].conteudo[0].text, /Motivo: pede permissão \(modo default\)/);
  f.responder('perm1', { decisao: 'permitir' });
  assert.strictEqual((await p).behavior, 'allow');
  const r = await f.decidirPermissao('AskUserQuestion', { questions: [] }, { toolUseID: 'perg1' });
  assert.strictEqual(r.behavior, 'allow');
  assert.strictEqual(pai.enviado.length, 1);
  assert.ok(!f.pendentes.has('perg1'));
});

// ---- conversas do PC: listar, ler e adotar ----
async function montarAdocao() {
  const fs = require('node:fs');
  const { ferramentasDeOrquestrador } = await carregar();
  const { g, pai, filho } = await montarSessoes();
  const cfg = fs.mkdtempSync(path.join(os.tmpdir(), 'orq-cfg-'));
  process.env.CLAUDE_CONFIG_DIR = cfg;
  const proj = path.join(cfg, 'projects', 'p1');
  fs.mkdirSync(proj, { recursive: true });
  const escrever = (sid, cwd, pedido, idadeMs = 10 * 60 * 1000) => {
    const arq = path.join(proj, `${sid}.jsonl`);
    const l = [
      { type: 'ai-title', aiTitle: `Titulo ${sid}` },
      { type: 'user', cwd, timestamp: '2026-12-09T10:00:00Z', message: { role: 'user', content: pedido } },
      { type: 'assistant', message: { content: [{ type: 'text', text: `feito ${sid}` }] } },
    ];
    fs.writeFileSync(arq, l.map((x) => JSON.stringify(x)).join('\n'));
    const t = new Date(Date.now() - idadeMs);
    fs.utimesSync(arq, t, t);
  };
  const f = Object.fromEntries(ferramentasDeOrquestrador({ sessao: pai }).map((t) => [t.name, t.handler]));
  return { g, pai, filho, escrever, f, cfg, tmp: pai.meta.pasta };
}

test('agente_adotar: conversa da tela parada', async () => {
  const { g, pai, f, tmp } = await montarAdocao();
  const c = await g.criar({ pasta: tmp, titulo: 'solta' });
  c.enviar = () => {};
  c.encerrar = () => {};
  const r = await f.agente_adotar({ id: c.meta.id });
  assert.ok(!r.isError, r.content[0].text);
  assert.match(r.content[0].text, /Sem instrução/);
  assert.strictEqual(c.meta.pai, pai.meta.id);
  assert.strictEqual(c.meta.agente.adotada, true);
  assert.match((await f.agente_adotar({ id: c.meta.id })).content[0].text, /já é seu agente/);
  assert.match((await f.agente_adotar({ id: pai.meta.id })).content[0].text, /própria conversa/);
  const t = await g.criar({ pasta: tmp });
  t.mudar({ status: 'trabalhando' });
  const r2 = await f.agente_adotar({ id: t.meta.id });
  assert.ok(r2.isError);
  assert.match(r2.content[0].text, /rodando agora/);
  assert.ok(!t.meta.pai);
});

test('agente_adotar: conversa do terminal', async () => {
  const { g, pai, f, escrever, tmp } = await montarAdocao();
  escrever('sid-parada', tmp, 'faça x');
  escrever('sid-ativa', tmp, 'faça y', 1000);
  const enviados = [];
  const orig = g.criar.bind(g);
  g.criar = async (o) => { const s = await orig(o); s.enviar = (m) => enviados.push(m); return s; };
  const r0 = await f.agente_adotar({ id: 'sid-ativa' });
  assert.ok(r0.isError);
  assert.match(r0.content[0].text, /confirmado_ativa/);
  assert.strictEqual(g.filhos(pai.meta.id).length, 0);
  assert.match((await f.agente_adotar({ id: 'nao-existe' })).content[0].text, /id desconhecido/);
  const r = await f.agente_adotar({ id: 'sid-parada', instrucao: 'continue' });
  assert.ok(!r.isError, r.content[0].text);
  assert.match(r.content[0].text, /terminal, modo acceptEdits\)\. Mandei a instrução/);
  const [ag] = g.filhos(pai.meta.id);
  assert.strictEqual(ag.meta.claudeSid, 'sid-parada');
  assert.strictEqual(ag.meta.modo, 'acceptEdits');
  assert.strictEqual(ag.meta.agente.adotada, true);
  assert.strictEqual(enviados[0].origem, 'principal');
  const r2 = await f.agente_adotar({ id: 'sid-ativa', confirmado_ativa: true });
  assert.ok(!r2.isError, r2.content[0].text);
});

test('conversas_listar e conversa_ler', async () => {
  const { g, pai, f, escrever, tmp } = await montarAdocao();
  escrever('sid-a', tmp, 'pedido a');
  escrever('sid-b', tmp, 'pedido b');
  const c = await g.criar({ pasta: tmp, titulo: 'da tela', retomar: 'sid-b' });
  const l = (await f.conversas_listar({})).content[0].text;
  assert.match(l, /\[sid-a\] Titulo sid-a .* terminal · parada/);
  assert.ok(!l.includes('[sid-b]'));
  assert.match(l, new RegExp(`\\[${c.meta.id}\\] da tela .* tela`));
  assert.ok(!l.includes(`[${pai.meta.id}]`));
  assert.match((await f.conversas_listar({ busca: 'zzzz' })).content[0].text, /Nenhuma conversa/);
  const r = await f.conversa_ler({ id: 'sid-a' });
  assert.match(r.content[0].text, /Usuário: pedido a/);
  assert.match(r.content[0].text, /Resposta: feito sid-a/);
  assert.ok((await f.conversa_ler({ id: 'nada' })).isError);
});

test('instrucoesDoAgente: modo muda a frase de acesso', async () => {
  const { instrucoesDoAgente } = await carregar();
  assert.match(instrucoesDoAgente('C:/p'), /roda liberado dentro de C:\/p/);
  const t = instrucoesDoAgente('C:/p', 'acceptEdits');
  assert.ok(!t.includes('roda liberado'));
  assert.match(t, /pedidos de permissão vão para o orquestrador/);
});
