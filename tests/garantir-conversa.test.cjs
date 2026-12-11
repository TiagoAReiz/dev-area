const test = require('node:test');
const assert = require('node:assert/strict');
const carregar = () => import('../plugin/app/tela/lib/garantir-conversa.ts');
const base = { conversa: true, travada: false, ouvindo: true, falando: false, audioLiberado: true, exigeGesto: false };

test('garantir: conversa desligada liga e abre o microfone', async () => {
  const { planoGarantirConversa } = await carregar();
  const p = planoGarantirConversa({ ...base, conversa: false, ouvindo: false });
  assert.equal(p.ligar, true); assert.equal(p.ouvir, true); assert.equal(p.destravar, false); assert.equal(p.calar, false);
});
test('garantir: ligada com microfone fechado só reabre', async () => {
  const { planoGarantirConversa } = await carregar();
  const p = planoGarantirConversa({ ...base, ouvindo: false });
  assert.deepEqual(p, { ligar: false, destravar: false, calar: false, ouvir: true, liberarAudio: false, pedirToque: false });
});
test('garantir: travada destrava e reabre', async () => {
  const { planoGarantirConversa } = await carregar();
  const p = planoGarantirConversa({ ...base, travada: true, ouvindo: false });
  assert.equal(p.destravar, true); assert.equal(p.ouvir, true); assert.equal(p.ligar, false);
});
test('garantir: falando interrompe (barge-in) e passa a ouvir', async () => {
  const { planoGarantirConversa } = await carregar();
  const p = planoGarantirConversa({ ...base, falando: true });
  assert.equal(p.calar, true); assert.equal(p.ouvir, true);
});
test('garantir: iOS sem áudio liberado pede o toque; desktop só tenta liberar', async () => {
  const { planoGarantirConversa } = await carregar();
  assert.equal(planoGarantirConversa({ ...base, audioLiberado: false, exigeGesto: true }).pedirToque, true);
  const d = planoGarantirConversa({ ...base, audioLiberado: false });
  assert.equal(d.pedirToque, false); assert.equal(d.liberarAudio, true);
});
test('garantir: tudo certo não muda nada (só mantém o microfone aberto)', async () => {
  const { planoGarantirConversa } = await carregar();
  const p = planoGarantirConversa(base);
  assert.deepEqual(p, { ligar: false, destravar: false, calar: false, ouvir: false, liberarAudio: false, pedirToque: false });
});
