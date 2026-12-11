'use strict';
// Contexto fixo dos agentes/Jorel: níveis, Chrome só quando precisa, Taylor e conversas comuns intactas.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const ctx = () => import(pathToFileURL(path.join(APP, 'contexto-agentes.mjs')).href);
const orq = () => import(pathToFileURL(path.join(APP, 'orquestrador.mjs')).href);

test('nível: padrão enxuto, inválido volta ao padrão', async () => {
  const { nivelDeContexto } = await ctx();
  assert.equal(nivelDeContexto(), 'enxuto');
  assert.equal(nivelDeContexto({ contextoAgentes: 'minimo' }), 'minimo');
  assert.equal(nivelDeContexto({ contextoAgentes: 'x' }), 'enxuto');
});

test('Taylor e conversas comuns nunca são afetadas, em nenhum nível', async () => {
  const { opcoesDeContexto } = await ctx();
  for (const nivel of ['completo', 'enxuto', 'minimo']) {
    for (const meta of [{ principal: true }, {}, { id: 'x', ia: 'claude' }]) {
      const o = opcoesDeContexto(meta, nivel);
      assert.equal(o.aplica, false, `${nivel} ${JSON.stringify(meta)}`);
      assert.equal(o.strictMcp, false);
      assert.equal(o.chrome, true);
      assert.deepEqual(o.fontes, ['user', 'project', 'local']);
    }
  }
});

test('agente: enxuto tira conectores e skills; Chrome só se marcado (ou sem marca)', async () => {
  const { opcoesDeContexto } = await ctx();
  const dev = opcoesDeContexto({ pai: 'p', chrome: false }, 'enxuto');
  assert.deepEqual([dev.aplica, dev.strictMcp, dev.semSkills, dev.chrome], [true, true, true, false]);
  assert.deepEqual(dev.fontes, ['user', 'project', 'local'], 'enxuto mantém hooks e perfil do usuário');
  assert.equal(opcoesDeContexto({ pai: 'p', chrome: true }, 'enxuto').chrome, true, 'QA mantém o Chrome');
  assert.equal(opcoesDeContexto({ pai: 'p' }, 'enxuto').chrome, true, 'agente adotado, sem marca: mantém');
  assert.equal(opcoesDeContexto({ pai: 'p', chrome: false }, 'completo').aplica, false);
});

test('mínimo: sem configuração de usuário e sem atribuição de IA nos commits', async () => {
  const { opcoesDeContexto } = await ctx();
  const m = opcoesDeContexto({ pai: 'p', chrome: false }, 'minimo');
  assert.deepEqual(m.fontes, ['project', 'local']);
  assert.deepEqual(m.extraSettings.attribution, { commit: '', pr: '' });
  assert.equal(m.extraSettings.includeCoAuthoredBy, false);
});

test('Jorel: sem Chrome por padrão, com Chrome se marcado', async () => {
  const { opcoesDeContexto } = await ctx();
  assert.equal(opcoesDeContexto({ jorel: true }, 'enxuto').chrome, false);
  assert.equal(opcoesDeContexto({ jorel: true, chrome: true }, 'enxuto').chrome, true);
  assert.equal(opcoesDeContexto({ jorel: true }, 'completo').aplica, false);
});

test('precisaDeChrome e agente_criar marcam o agente', async () => {
  const { precisaDeChrome } = await ctx();
  assert.equal(precisaDeChrome('QA da tela', 'rode o roteiro'), true);
  assert.equal(precisaDeChrome('Responder Slack', 'avise no canal'), true);
  assert.equal(precisaDeChrome('Implementar rota', 'crie o endpoint /api/x e testes'), false);
  const { ferramentasDeOrquestrador } = await orq();
  const criadas = [];
  const filho = (id) => ({ meta: { id, status: 'nova' }, enviar() {}, mudar() {} });
  const sessao = { meta: { id: 'p', pasta: 'C:/b' }, g: { ativosDe: () => 0, async criar(o) { criadas.push(o); return filho('n'); } } };
  const f = Object.fromEntries(ferramentasDeOrquestrador({ sessao }).map((t) => [t.name, t.handler]));
  await f.agente_criar({ tarefa: 'implemente a rota /api/x', titulo: 'rota' });
  await f.agente_criar({ tarefa: 'faça o QA no navegador', titulo: 'qa' });
  await f.agente_criar({ tarefa: 'implemente a rota', titulo: 'forçado', chrome: true });
  assert.deepEqual(criadas.map((c) => c.chrome), [false, true, true]);
});
