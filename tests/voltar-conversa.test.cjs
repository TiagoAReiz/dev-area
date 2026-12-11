'use strict';
// "Voltar para aqui" (plugin/app/voltar-conversa.mjs + Sessao.voltarPara): corte dos eventos da tela e escolha do ponto
// de retomada do Claude (fork do transcript), sem chamar a API: o SDK de transcript é trocado por um falso.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const modulo = () => import('../plugin/app/voltar-conversa.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voltar-'));

const EVENTOS = [
  { k: 'user', texto: 'oi', uuid: 'u1', t: 1 },
  { k: 'texto', texto: 'olá', t: 2 },
  { k: 'fim', ok: true, t: 3 },
  { k: 'user', texto: 'a senha é 42', uuid: 'u2', t: 4 },
  { k: 'ferramenta', id: 'f1', nome: 'Bash', t: 5 },
  { k: 'texto', texto: 'anotado', t: 6 },
  { k: 'user', texto: 'e agora?', uuid: 'u3', t: 7 },
  { k: 'texto', texto: 'pronto', t: 8 },
];

// cadeia do SDK (getSessionMessages com includeSystemMessages) que corresponde aos eventos acima
const CADEIA = [
  { type: 'user', uuid: 'u1', message: { role: 'user', content: 'oi' } },
  { type: 'assistant', uuid: 'a1', message: { content: 'olá' } },
  { type: 'system', uuid: 's1' },
  { type: 'user', uuid: 'u2', message: { role: 'user', content: 'a senha é 42' } },
  { type: 'assistant', uuid: 'a2', message: { content: 'tool' } },
  { type: 'user', uuid: 'r2', message: { content: 'tool_result' } },
  { type: 'assistant', uuid: 'a3', message: { content: 'anotado' } },
  { type: 'user', uuid: 'u3', message: { role: 'user', content: 'e agora?' } },
  { type: 'assistant', uuid: 'a4', message: { content: 'pronto' } },
];

test('cortarEventos corta da mensagem (inclusive) para baixo', async () => {
  const { cortarEventos } = await modulo();
  const c = cortarEventos(EVENTOS, 'u2');
  assert.equal(c.alvo.texto, 'a senha é 42');
  assert.deepEqual(c.mantidos.map((e) => e.t), [1, 2, 3]);
  assert.deepEqual(c.removidos.map((e) => e.t), [4, 5, 6, 7, 8]);
  assert.equal(cortarEventos(EVENTOS, 'u1').mantidos.length, 0);
  assert.equal(cortarEventos(EVENTOS, 'nao-existe'), null);
  assert.equal(cortarEventos(EVENTOS, ''), null);
  // só mensagem do usuário serve de ponto de corte
  assert.equal(cortarEventos([{ k: 'texto', uuid: 'x' }], 'x'), null);
});

test('pontoDeRetomada: fork na entrada anterior, sessão nova no começo, null fora da cadeia', async () => {
  const { pontoDeRetomada } = await modulo();
  assert.deepEqual(pontoDeRetomada(CADEIA, 'u2'), { tipo: 'fork', ate: 's1', indice: 3 });
  assert.deepEqual(pontoDeRetomada(CADEIA, 'u3'), { tipo: 'fork', ate: 'a3', indice: 7 });
  assert.deepEqual(pontoDeRetomada(CADEIA, 'u1'), { tipo: 'nova' });
  // só system antes (ex.: aviso inicial) também é começar do zero
  assert.deepEqual(pontoDeRetomada([{ type: 'system', uuid: 's0' }, ...CADEIA], 'u1'), { tipo: 'nova' });
  assert.equal(pontoDeRetomada(CADEIA, 'sumiu'), null);
});

test('mapearUuids casa por posição e, se o tamanho mudar, por tipo + conteúdo', async () => {
  const { mapearUuids, remapearEventos } = await modulo();
  const antigas = CADEIA.slice(0, 3);
  const novas = antigas.map((m, i) => ({ ...m, uuid: `n${i}` }));
  const mapa = mapearUuids(antigas, novas);
  assert.equal(mapa.get('u1'), 'n0');
  const semSystem = novas.filter((m) => m.type !== 'system');
  const m2 = mapearUuids(antigas, semSystem);
  assert.equal(m2.get('u1'), 'n0');
  assert.equal(m2.get('a1'), 'n1');
  assert.equal(m2.has('s1'), false);
  // evento sem par perde o uuid (não aponta para uma mensagem que não existe mais)
  const evs = remapearEventos([{ k: 'user', uuid: 'u1' }, { k: 'user', uuid: 'zz' }, { k: 'texto', texto: 'x' }], mapa);
  assert.deepEqual(evs, [{ k: 'user', uuid: 'n0' }, { k: 'user' }, { k: 'texto', texto: 'x' }]);
});

// Sessão de verdade (Sessoes/Sessao) com o SDK de transcript falso
async function montar({ cadeia = CADEIA, eventos = EVENTOS, meta = {} } = {}) {
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const dir = tmp();
  const emitidos = [];
  const chamadas = [];
  const transcripts = new Map([['sid-velho', cadeia]]);
  const sdk = {
    getSessionMessages: async (sid, op) => { chamadas.push(['get', sid, op]); return transcripts.get(sid) || []; },
    forkSession: async (sid, op) => {
      chamadas.push(['fork', sid, op]);
      const fonte = transcripts.get(sid);
      const i = fonte.findIndex((m) => m.uuid === op.upToMessageId);
      transcripts.set('sid-novo', fonte.slice(0, i + 1).map((m) => ({ ...m, uuid: `novo-${m.uuid}` })));
      return { sessionId: 'sid-novo' };
    },
  };
  const id = 'abc123';
  const m = { id, pasta: dir, titulo: 't', modelo: '', modo: 'default', status: 'pronta', criada: 0, atualizada: 0, custo: 0, claudeSid: 'sid-velho', arquivada: false, ia: 'claude', ...meta };
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(m));
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), eventos.map((e) => `${JSON.stringify(e)}\n`).join(''));
  const g2 = new Sessoes({ dir, pluginDir: dir, emitir: (sid, ev) => emitidos.push([sid, ev]), sdk });
  return { g: g2, s: g2.pegar(id), dir, emitidos, chamadas, transcripts };
}

test('voltarPara: corta os eventos, faz fork até a entrada anterior e passa a retomar a sessão nova', async () => {
  const { s, emitidos, chamadas, dir } = await montar();
  const r = await s.voltarPara('u3');
  assert.equal(r.texto, 'e agora?');
  assert.equal(r.removidos, 2);
  assert.equal(r.sessaoNova, false);
  const fork = chamadas.find((c) => c[0] === 'fork');
  assert.equal(fork[1], 'sid-velho');
  assert.equal(fork[2].upToMessageId, 'a3');
  assert.equal(fork[2].dir, dir);
  assert.equal(s.meta.claudeSid, 'sid-novo');
  assert.deepEqual(s.meta.sidsAnteriores, ['sid-velho']);
  const evs = s.eventos();
  assert.deepEqual(evs.map((e) => e.t), [1, 2, 3, 4, 5, 6]);
  // os uuids das mensagens que ficaram apontam para o transcript novo (o próximo "voltar" continua funcionando)
  assert.deepEqual(evs.filter((e) => e.k === 'user').map((e) => e.uuid), ['novo-u1', 'novo-u2']);
  assert.ok(fs.existsSync(path.join(dir, 'abc123.jsonl.bak')));
  assert.ok(emitidos.some(([, ev]) => ev.k === 'cortou' && ev.eventos.length === 6));
  // de novo, agora na sessão nova
  const r2 = await s.voltarPara('novo-u2');
  assert.equal(r2.texto, 'a senha é 42');
  assert.equal(chamadas.filter((c) => c[0] === 'fork').pop()[2].upToMessageId, 'novo-s1');
  assert.equal(s.eventos().length, 3);
});

test('voltarPara na primeira mensagem começa uma sessão do zero (sem fork)', async () => {
  const { s, chamadas } = await montar();
  const r = await s.voltarPara('u1');
  assert.equal(r.sessaoNova, true);
  assert.equal(s.meta.claudeSid, null);
  assert.equal(s.meta.status, 'nova');
  assert.equal(s.eventos().length, 0);
  assert.equal(chamadas.some((c) => c[0] === 'fork'), false);
});

test('voltarPara recusa conversa rodando, outra IA, mensagem desconhecida e corte antes de compactação', async () => {
  let x = await montar();
  x.s.meta.status = 'trabalhando'; // (ao carregar do disco, 'trabalhando' vira 'parada')
  await assert.rejects(x.s.voltarPara('u2'), /rodando/);
  assert.equal(x.s.eventos().length, EVENTOS.length);
  x = await montar({ meta: { ia: 'codex' } });
  await assert.rejects(x.s.voltarPara('u2'), /Claude/);
  x = await montar();
  await assert.rejects(x.s.voltarPara('nada'), /não encontrada/);
  // compactação: a cadeia começa depois de u1/u2 (só sobra u3 em diante)
  x = await montar({ cadeia: [{ type: 'system', uuid: 'cb' }, ...CADEIA.slice(7)] });
  await assert.rejects(x.s.voltarPara('u2'), /compactação/);
  assert.equal(x.s.eventos().length, EVENTOS.length);
});

test('voltarPara numa mensagem que nunca chegou ao Claude só corta a tela e mantém a sessão', async () => {
  const eventos = [...EVENTOS, { k: 'user', texto: 'falhou', uuid: 'u4', t: 9 }, { k: 'fim', ok: false, t: 10 }];
  const { s, chamadas } = await montar({ eventos });
  const r = await s.voltarPara('u4');
  assert.equal(r.texto, 'falhou');
  assert.equal(s.meta.claudeSid, 'sid-velho');
  assert.equal(chamadas.some((c) => c[0] === 'fork'), false);
  assert.equal(s.eventos().length, EVENTOS.length);
});

test('voltarPara avisa dos agentes filhos criados depois do ponto (sem apagar)', async () => {
  const x = await montar();
  const filho = { id: 'f00001', pasta: x.dir, titulo: 'agente novo', status: 'pronta', criada: 6, atualizada: 6, pai: 'abc123', ia: 'claude', agente: { tarefa: 'x' } };
  const velho = { ...filho, id: 'f00002', titulo: 'agente velho', criada: 2 };
  for (const f of [filho, velho]) fs.writeFileSync(path.join(x.dir, `${f.id}.json`), JSON.stringify(f));
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const g = new Sessoes({ dir: x.dir, pluginDir: x.dir, emitir: () => {}, sdk: { getSessionMessages: async () => CADEIA, forkSession: async () => ({ sessionId: 'n' }) } });
  const r = await g.pegar('abc123').voltarPara('u2');
  assert.deepEqual(r.agentes.map((a) => a.titulo), ['agente novo']);
  assert.ok(g.pegar('f00001'));
});
