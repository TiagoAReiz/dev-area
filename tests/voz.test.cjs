const test = require('node:test');
const assert = require('node:assert/strict');

test('fala: trechos fecham frase, param antes de código e do corte da tela', async () => {
  const { proximoTrecho, limparParaFala } = await import('../plugin/app/web/voz.js');
  assert.equal(proximoTrecho('Oi, tudo bem? Estou ', 0).trecho, 'Oi, tudo bem?');
  assert.equal(proximoTrecho('Sem ponto ainda', 0), null);
  const t = 'Fiz o ajuste. Veja:\n```js\nx()\n```\nmais';
  const a = proximoTrecho(t, 0);
  assert.equal(a.trecho.trim(), 'Fiz o ajuste. Veja:');
  assert.ok(!proximoTrecho(t, a.ate)?.trecho.trim(), 'não entra no código');
  const c = 'Pronto, subiu. Detalhes abaixo.\n---\n- item. outro.';
  const b1 = proximoTrecho(c, 0);
  assert.ok(!proximoTrecho(c, b1.ate)?.trecho.trim(), 'não passa do ---');
  assert.equal(limparParaFala('**Feito**: veja [o PR](https://x.y/1) e `npm test`.'), 'Feito: veja o PR e npm test.');
  assert.match(limparParaFala('Assim:\n```\ncodigo\n```'), /trecho de código na tela/);
});

test('voz do servidor: sem Piper informa e recusa falar', async () => {
  const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');
  const { Voz } = await import('../plugin/app/voz.mjs');
  const v = new Voz(fs.mkdtempSync(path.join(os.tmpdir(), 'voz-')));
  assert.equal(v.estado().piper, false);
  await assert.rejects(v.falar('oi'), /Piper não instalado/);
});
