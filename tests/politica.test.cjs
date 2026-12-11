'use strict';
// Política de modelo/effort por tipo de tarefa: sugestão pela descrição, teto do opus e override da Taylor.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const pol = () => import(pathToFileURL(path.join(APP, 'politica.mjs')).href);
const orq = () => import(pathToFileURL(path.join(APP, 'orquestrador.mjs')).href);

test('sugerirPolitica: leve -> haiku/low, normal -> sonnet, pesado -> opus', async () => {
  const { sugerirPolitica } = await pol();
  const casos = [
    [{ titulo: 'Renomear função', tarefa: 'Renomeie getUser para fetchUser em src/' }, 'haiku', 'low'],
    [{ titulo: 'Achar onde fica o hook', tarefa: 'Localize onde o hook de SessionStart é registrado e me diga o arquivo' }, 'haiku', 'low'],
    [{ titulo: 'Responder no Slack', tarefa: 'Escreva a mensagem avisando que o PR subiu' }, 'haiku', 'low'],
    [{ titulo: 'Implementar rota de gasto', tarefa: 'Implemente a rota GET /api/gasto e os testes' }, 'sonnet', ''],
    [{ titulo: 'Corrigir bug do login', tarefa: 'Corrija o bug em que o cookie expira cedo' }, 'sonnet', ''],
    [{ titulo: 'Arquitetura do cache', tarefa: 'Projete a arquitetura de cache distribuído e compare trade-offs' }, 'opus', ''],
    [{ titulo: 'Migração', tarefa: 'Planeje a migração do sistema inteiro' }, 'opus', ''],
  ];
  for (const [e, modelo, effort] of casos) {
    const r = await sugerirPolitica(e);
    assert.equal(r.modelo, modelo, `${e.titulo} -> ${r.modelo} (${r.motivo})`);
    assert.equal(r.effort, effort, e.titulo);
    assert.ok(r.motivo);
  }
  // "renomear" mas é implementação: não vira haiku
  assert.equal((await sugerirPolitica({ titulo: 'x', tarefa: 'Implemente o componente e renomeie o antigo' })).modelo, 'sonnet');
  // tarefa leve mas gigante (prompt longo) fica no sonnet
  assert.equal((await sugerirPolitica({ titulo: 'Resumir', tarefa: `resuma ${'x'.repeat(1500)}` })).modelo, 'sonnet');
  assert.equal((await sugerirPolitica({ titulo: 'a', tarefa: 'b', tamanho: 'G' })).modelo, 'opus');
  assert.deepEqual(await sugerirPolitica(), { modelo: 'sonnet', effort: '', motivo: 'implementação normal' });
});

test('teto: opus sugerido desce para sonnet com a janela no teto; a escolha da Taylor manda', async () => {
  const { aplicarTeto, escolherModelo } = await pol();
  const op = { modelo: 'opus', effort: '', motivo: 'pesado' };
  assert.equal(aplicarTeto(op, { pct: 80, teto: 90 }).modelo, 'opus');
  const d = aplicarTeto(op, { pct: 91, teto: 90 });
  assert.equal(d.modelo, 'sonnet');
  assert.match(d.motivo, /91%/);
  assert.equal(aplicarTeto({ modelo: 'haiku', effort: 'low', motivo: 'x' }, { pct: 99, teto: 90 }).modelo, 'haiku');
  assert.equal(aplicarTeto(op, { pct: null }).modelo, 'opus', 'sem leitura não rebaixa');

  const pesada = { titulo: 'Arquitetura', tarefa: 'projete a arquitetura do sistema' };
  assert.equal(escolherModelo(pesada, { pct: 95, teto: 90 }).modelo, 'sonnet');
  assert.equal(escolherModelo(pesada, { pct: 95, teto: 90 }).automatico, true);
  const sobre = escolherModelo({ ...pesada, modelo: 'opus', effort: 'high' }, { pct: 95, teto: 90 });
  assert.deepEqual([sobre.modelo, sobre.effort, sobre.automatico], ['opus', 'high', false]);
  assert.equal(escolherModelo({ titulo: 'Renomear', tarefa: 'renomeie x', effort: 'medium' }).effort, 'medium', 'effort explícito vence a política');
});

test('agente_criar usa a política e a orientação do orquestrador a descreve', async () => {
  const { ferramentasDeOrquestrador, instrucoesDoOrquestrador } = await orq();
  const criadas = [];
  const filho = (id) => ({ meta: { id, status: 'nova' }, enviar() {}, mudar() {} });
  const sessao = { meta: { id: 'p', pasta: 'C:/b' }, g: { ativosDe: () => 0, async criar(o) { criadas.push(o); return filho('n'); }, pctCincoHoras: () => 95, config: () => ({}) } };
  const f = Object.fromEntries(ferramentasDeOrquestrador({ sessao }).map((t) => [t.name, t.handler]));
  const r1 = await f.agente_criar({ tarefa: 'Renomeie a variável foo para bar', titulo: 'renomear' });
  assert.deepEqual([criadas[0].modelo, criadas[0].effort], ['haiku', 'low']);
  assert.match(r1.content[0].text, /haiku\/low/);
  await f.agente_criar({ tarefa: 'Projete a arquitetura do cache', titulo: 'arq' });
  assert.equal(criadas[1].modelo, 'sonnet', 'opus automático desce com a janela em 95%');
  assert.match(instrucoesDoOrquestrador(), /haiku/);
  assert.match(instrucoesDoOrquestrador(), /confirmado=true/);
});
