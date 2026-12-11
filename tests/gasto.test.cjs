'use strict';
// Gasto de tokens: pesos por modelo, custo relativo, delta do modelUsage acumulado, agregação por dia/hora e RegistroUso.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const gasto = () => import(pathToFileURL(path.join(APP, 'gasto.mjs')).href);
const lim = () => import(pathToFileURL(path.join(APP, 'limites.mjs')).href);

test('pesos: mescla o arquivo do usuário sobre o padrão e ignora valor inválido', async () => {
  const { mesclarPesos, PESOS_PADRAO, carregarPesos } = await gasto();
  const p = mesclarPesos({ modelos: { opus: 3, haiku: -1, novo: 2 }, tokens: { saida: 'x', cacheLido: 0.2 } });
  assert.equal(p.modelos.opus, 3);
  assert.equal(p.modelos.haiku, PESOS_PADRAO.modelos.haiku, 'negativo cai no padrão');
  assert.equal(p.modelos.novo, 2);
  assert.equal(p.tokens.saida, PESOS_PADRAO.tokens.saida);
  assert.equal(p.tokens.cacheLido, 0.2);
  const doDisco = carregarPesos({ usuario: path.join(os.tmpdir(), 'nao-existe-pesos.json') });
  assert.ok(doDisco.modelos.opus > doDisco.modelos.sonnet && doDisco.modelos.sonnet > doDisco.modelos.haiku, 'opus > sonnet > haiku');
});

test('custo relativo: saída pesa mais, cache lido pesa pouco e opus custa mais que haiku', async () => {
  const { custoRelativo, familiaDoModelo, PESOS_PADRAO } = await gasto();
  assert.equal(familiaDoModelo('claude-opus-4-5-20251101'), 'opus');
  assert.equal(familiaDoModelo('claude-haiku-5-5'), 'haiku');
  assert.equal(familiaDoModelo('qualquer'), 'sonnet');
  const u = { entrada: 1000, saida: 0, cacheLido: 0, cacheEscrito: 0 };
  assert.equal(custoRelativo(u, 'sonnet', PESOS_PADRAO), 1);
  assert.ok(custoRelativo({ saida: 1000 }, 'sonnet') > custoRelativo({ entrada: 1000 }, 'sonnet'));
  assert.ok(custoRelativo({ cacheLido: 1000 }, 'sonnet') < custoRelativo({ entrada: 1000 }, 'sonnet'));
  assert.ok(custoRelativo(u, 'opus') > custoRelativo(u, 'sonnet') && custoRelativo(u, 'sonnet') > custoRelativo(u, 'haiku'));
  assert.equal(custoRelativo(null, 'sonnet'), 0);
});

test('modelUsage é acumulado: o delta vira o gasto do turno, e um reinício do processo não dá negativo', async () => {
  const { usoDoResultado, deltaDoAcumulado } = await gasto();
  const r1 = { modelUsage: { 'claude-haiku-5-5': { inputTokens: 1171, outputTokens: 18, cacheReadInputTokens: 0, cacheCreationInputTokens: 20395 } } };
  const r2 = { modelUsage: { 'claude-haiku-5-5': { inputTokens: 1173, outputTokens: 21, cacheReadInputTokens: 15655, cacheCreationInputTokens: 25169 } } };
  const ant = {};
  const t1 = deltaDoAcumulado(ant, usoDoResultado(r1));
  const t2 = deltaDoAcumulado(ant, usoDoResultado(r2));
  assert.equal(t1[0].cacheEscrito, 20395);
  assert.deepEqual([t2[0].entrada, t2[0].saida, t2[0].cacheLido, t2[0].cacheEscrito], [2, 3, 15655, 4774]);
  // processo novo (acumulado menor que o anterior): usa o valor como está
  const t3 = deltaDoAcumulado(ant, usoDoResultado(r1));
  assert.equal(t3[0].cacheEscrito, 20395);
  // sem modelUsage cai no usage do turno, sem delta
  const so = usoDoResultado({ model: 'claude-sonnet-5-5', usage: { input_tokens: 5, output_tokens: 7, cache_read_input_tokens: 9, cache_creation_input_tokens: 11 } });
  assert.deepEqual(deltaDoAcumulado({}, so).map((l) => [l.entrada, l.saida, l.cacheLido, l.cacheEscrito]), [[5, 7, 9, 11]]);
  assert.equal(usoDoResultado({}).length, 0);
});

test('agregação: por conversa/dia, ranking, buckets de hora e janela', async () => {
  const { acumularGasto, resumoDoDia, totalDesde, diaLocal, PESOS_PADRAO } = await gasto();
  const dados = {};
  const t = new Date(2026, 11, 10, 14, 30).getTime();
  const lin = (modelo, n) => [{ modelo, entrada: n, saida: 0, cacheLido: 0, cacheEscrito: 0 }];
  acumularGasto(dados, { id: 'a', titulo: '🤖 faz x', pai: 'p' }, lin('claude-opus-4-5', 1000), { t, pesos: PESOS_PADRAO });
  acumularGasto(dados, { id: 'a' }, lin('claude-opus-4-5', 1000), { t: t + 1000, pesos: PESOS_PADRAO });
  acumularGasto(dados, { id: 'b', titulo: 'conversa', principal: true }, lin('claude-haiku-5-5', 1000), { t, pesos: PESOS_PADRAO });
  const r = resumoDoDia(dados, diaLocal(t));
  assert.equal(r.conversas, 2);
  assert.equal(r.ranking[0].id, 'a', 'o opus que rodou 2 turnos gastou mais');
  assert.equal(r.ranking[0].turnos, 2);
  assert.equal(r.ranking[0].pai, 'p');
  assert.equal(r.total.entrada, 3000);
  // janela: 14h entra, 12h (antes do bucket) não
  const d1 = totalDesde(dados, new Date(2026, 11, 10, 13, 0).getTime(), { ate: t + 60_000 });
  assert.equal(d1.entrada, 3000);
  const d2 = totalDesde(dados, new Date(2026, 11, 10, 15, 0).getTime(), { ate: t + 3600_000 * 3 });
  assert.equal(d2.entrada, 0);
  // poda: só os últimos dias
  for (let i = 0; i < 20; i++) acumularGasto(dados, { id: 'c' }, lin('sonnet', 1), { t: t - i * 86400_000, manterDias: 14 });
  assert.ok(Object.keys(dados.dias).length <= 14);
});

test('contexto fixo: soma só system prompt/ferramentas/skills/MCP', async () => {
  const { contextoFixo } = await gasto();
  const c = contextoFixo({ categorias: [{ id: 'sys', nome: 'System prompt', tokens: 3000 }, { id: 'skills', nome: 'Skills', tokens: 9000 }, { id: 'msgs', nome: 'Messages', tokens: 500 }] });
  assert.equal(c.tokens, 12000);
  assert.equal(contextoFixo(null).tokens, 0);
});

test('RegistroUso: grava o gasto sem estragar o registro do Codex/Gemini e relê do disco', async () => {
  const { RegistroUso } = await lim();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gasto-'));
  const arq = path.join(dir, 'limites.json');
  const reg = new RegistroUso({ arquivo: arq });
  reg.anotar('codex', { ok: true, uso: { input_tokens: 10, output_tokens: 2 }, modelo: 'm' });
  reg.anotarGasto({ id: 'x', titulo: 'T' }, [{ modelo: 'claude-sonnet-5-5', entrada: 2000, saida: 100, cacheLido: 0, cacheEscrito: 0 }]);
  const outro = new RegistroUso({ arquivo: arq });
  assert.equal(outro.hoje('codex').execucoes, 1, 'o registro das outras IAs continua');
  const r = outro.resumoGasto();
  assert.equal(r.ranking[0].id, 'x');
  assert.equal(r.ranking[0].titulo, 'T');
  assert.ok(r.total.rel > 0);
  assert.equal(outro.gastoDesde(Date.now() - 3600_000).turnos, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});
