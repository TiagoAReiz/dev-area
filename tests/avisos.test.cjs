'use strict';
// Aviso antes de estourar a janela de 5 h: limiares, dedupe por ciclo, teto do opus e a confirmação em agente_criar.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const av = () => import(pathToFileURL(path.join(APP, 'avisos.mjs')).href);

test('limiares: padrão 70/90, configurável e inválido volta ao padrão', async () => {
  const { limiares, nivelDoPct } = await av();
  assert.deepEqual(limiares(), { aviso: 70, critico: 90 });
  assert.deepEqual(limiares({ aviso: 50, critico: 80 }), { aviso: 50, critico: 80 });
  assert.deepEqual(limiares({ aviso: 95, critico: 80 }), { aviso: 70, critico: 90 }, 'aviso >= crítico: padrão');
  assert.deepEqual(limiares({ aviso: 'x', critico: 0 }), { aviso: 70, critico: 90 });
  const l = limiares({ aviso: 50, critico: 80 });
  assert.equal(nivelDoPct(49.9, l), '');
  assert.equal(nivelDoPct(50, l), 'aviso');
  assert.equal(nivelDoPct(80, l), 'critico');
  assert.equal(nivelDoPct(null), '');
  assert.equal(nivelDoPct(69.9), '');
  assert.equal(nivelDoPct(70), 'aviso');
  assert.equal(nivelDoPct(90), 'critico');
});

test('decidirAviso: avisa uma vez por nível e por ciclo da janela', async () => {
  const { decidirAviso } = await av();
  const reseta = Date.parse('2026-12-11T20:00:00Z');
  let r = decidirAviso({}, { pct: 50, reseta });
  assert.equal(r.avisar, null);
  r = decidirAviso(r.estado, { pct: 72, reseta });
  assert.equal(r.avisar, 'aviso');
  r = decidirAviso(r.estado, { pct: 75, reseta: reseta + 3000 }); // reset varia uns segundos: mesmo ciclo
  assert.equal(r.avisar, null, 'não repete o aviso');
  r = decidirAviso(r.estado, { pct: 91, reseta });
  assert.equal(r.avisar, 'critico', 'subir de nível avisa de novo');
  r = decidirAviso(r.estado, { pct: 95, reseta });
  assert.equal(r.avisar, null);
  // janela resetou: ciclo novo, avisa de novo
  r = decidirAviso(r.estado, { pct: 71, reseta: reseta + 5 * 3600_000 });
  assert.equal(r.avisar, 'aviso');
  // voltou abaixo: zera
  r = decidirAviso(r.estado, { pct: 10, reseta: reseta + 5 * 3600_000 });
  assert.equal(r.estado.nivel, '');
  // estado corrompido não quebra
  assert.equal(decidirAviso('lixo', { pct: 80, reseta }).avisar, 'aviso');
});

test('janelaCincoHoras e teto do opus', async () => {
  const { janelaCincoHoras, opusPedeConfirmacao } = await av();
  assert.equal(janelaCincoHoras([{ tipo: 'seven_day', rotulo: 'Semana' }, { tipo: 'five_hour', rotulo: 'Sessão (5 h)', pct: 3 }]).pct, 3);
  assert.equal(janelaCincoHoras([{ tipo: 'session', rotulo: 'x' }]).tipo, 'session');
  assert.equal(janelaCincoHoras([]), null);
  assert.equal(opusPedeConfirmacao(89.9, 90), false);
  assert.equal(opusPedeConfirmacao(90, 90), true);
  assert.equal(opusPedeConfirmacao(null, 90), false, 'sem leitura da janela não bloqueia');
  assert.equal(opusPedeConfirmacao(50, 40), true);
});

test('textos do aviso: título, corpo com pct e reset, fala sem símbolos', async () => {
  const { textosDoAviso } = await av();
  const t = textosDoAviso('critico', 91.4, Date.now() + 3600_000);
  assert.match(t.corpo, /^91% usado, reseta às \d\d:\d\d$/);
  assert.match(t.fala, /noventa|91 por cento/);
  assert.ok(!/[%■▲]/.test(t.fala));
  assert.match(textosDoAviso('aviso', 72, null).corpo, /^72% usado$/);
});
