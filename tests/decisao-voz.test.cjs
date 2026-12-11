const test = require('node:test');
const assert = require('node:assert/strict');

const carregar = () => import('../plugin/app/tela/lib/decisao-voz.ts');

test('reconhecerDecisao: aprovar (com acento, caixa, pontuação e erros de transcrição)', async () => {
  const { reconhecerDecisao } = await carregar();
  for (const f of ['aprova', 'Aprovado!', 'APROVA.', 'pode', 'Pode sim.', 'sim', 'Sim, sim', 'libera', 'Manda ver!', 'a prova', 'aprovo', 'liberado', 'mandar ver']) {
    assert.deepEqual(reconhecerDecisao(f), { tipo: 'aprovar', todas: false }, f);
  }
});

test('reconhecerDecisao: negar', async () => {
  const { reconhecerDecisao } = await carregar();
  for (const f of ['nega', 'Negado.', 'não', 'Não!', 'NÃO PODE', 'cancela', 'cancelar', 'nego', 'não, não pode']) {
    assert.deepEqual(reconhecerDecisao(f), { tipo: 'negar', todas: false }, f);
  }
});

test('reconhecerDecisao: prefixo/sufixo Taylor e "escuta"', async () => {
  const { reconhecerDecisao } = await carregar();
  assert.deepEqual(reconhecerDecisao('Taylor, aprova.'), { tipo: 'aprovar', todas: false });
  assert.deepEqual(reconhecerDecisao('Teilor pode sim'), { tipo: 'aprovar', todas: false });
  assert.deepEqual(reconhecerDecisao('Escuta, nega'), { tipo: 'negar', todas: false });
  assert.deepEqual(reconhecerDecisao('pode, Taylor'), { tipo: 'aprovar', todas: false });
});

test('reconhecerDecisao: "todas"', async () => {
  const { reconhecerDecisao } = await carregar();
  assert.deepEqual(reconhecerDecisao('aprova todas'), { tipo: 'aprovar', todas: true });
  assert.deepEqual(reconhecerDecisao('Taylor, nega tudo.'), { tipo: 'negar', todas: true });
  assert.deepEqual(reconhecerDecisao('libera todos'), { tipo: 'aprovar', todas: true });
});

test('reconhecerDecisao: frases longas ou que não batem continuam mensagem', async () => {
  const { reconhecerDecisao } = await carregar();
  for (const f of [
    '', 'Taylor', 'todas', 'pode fazer o deploy agora', 'não sei se pode', 'aprova o PR do João depois do almoço',
    'sim mas antes roda os testes', 'não, espera, muda o nome da branch', 'nega e explica por quê', 'o que você acha',
    'pode me explicar isso', 'cancela a reunião de amanhã', 'aprovação', 'simples', 'nao entendi',
  ]) {
    assert.equal(reconhecerDecisao(f), null, f);
  }
});

test('reconhecerOpcao: número, ordinal, última e rótulo', async () => {
  const { reconhecerOpcao } = await carregar();
  const r = ['Seguir com Next.js (Recommended)', 'Voltar para Express', 'Deixar como está'];
  assert.equal(reconhecerOpcao('a primeira', r), 0);
  assert.equal(reconhecerOpcao('Taylor, opção 2', r), 1);
  assert.equal(reconhecerOpcao('opção dois', r), 1);
  assert.equal(reconhecerOpcao('a segunda opção', r), 1);
  assert.equal(reconhecerOpcao('a última', r), 2);
  assert.equal(reconhecerOpcao('3', r), 2);
  assert.equal(reconhecerOpcao('três', r), 2);
  assert.equal(reconhecerOpcao('opção um', r), 0);
  assert.equal(reconhecerOpcao('voltar para express', r), 1);
  assert.equal(reconhecerOpcao('Seguir com Next.js', r), 0);
  assert.equal(reconhecerOpcao('deixar como está.', r), 2);
});

test('reconhecerOpcao: fora do alcance ou frase livre dá null', async () => {
  const { reconhecerOpcao } = await carregar();
  const r = ['Sim', 'Não'];
  assert.equal(reconhecerOpcao('opção 3', r), null);
  assert.equal(reconhecerOpcao('a quinta', r), null);
  assert.equal(reconhecerOpcao('um', r), null); // "um" sozinho é ambíguo
  assert.equal(reconhecerOpcao('acho que a primeira é melhor mas depende', r), null);
  assert.equal(reconhecerOpcao('sim', r), 0);
  assert.equal(reconhecerOpcao('não', r), 1);
  assert.equal(reconhecerOpcao('qualquer', []), null);
});

const perm = (id, t, sid = 's') => ({ sid, ev: { k: 'permissao', id, t } });
const perg = (id, t, labels, sid = 's', extra = {}) => ({ sid, ev: { k: 'pergunta', id, t, perguntas: [{ question: 'Qual?', options: labels.map((label) => ({ label })), ...extra }] } });

test('planejarDecisao: uma permissão', async () => {
  const { planejarDecisao } = await carregar();
  assert.deepEqual(planejarDecisao('aprova', [perm('p1', 1)]), { acoes: [{ sid: 's', id: 'p1', corpo: { decisao: 'permitir' } }], aviso: 'Aprovado.' });
  assert.deepEqual(planejarDecisao('Taylor, não.', [perm('p1', 1, 'filho')]), { acoes: [{ sid: 'filho', id: 'p1', corpo: { decisao: 'negar' } }], aviso: 'Negado.' });
  assert.equal(planejarDecisao('pode fazer o deploy em produção', [perm('p1', 1)]), null);
  assert.equal(planejarDecisao('aprova', []), null);
});

test('planejarDecisao: várias permissões decide a mais antiga e diz quantas faltam; "todas" decide todas', async () => {
  const { planejarDecisao } = await carregar();
  const lista = [perm('b', 20, 'f1'), perm('a', 10), perm('c', 30)];
  const um = planejarDecisao('aprova', lista);
  assert.deepEqual(um.acoes, [{ sid: 's', id: 'a', corpo: { decisao: 'permitir' } }]);
  assert.equal(um.aviso, 'Aprovado. Faltam 2.');
  assert.equal(planejarDecisao('nega', lista.slice(0, 2)).aviso, 'Negado. Falta mais uma.');
  const todas = planejarDecisao('nega todas', lista);
  assert.equal(todas.acoes.length, 3);
  assert.ok(todas.acoes.every((a) => a.corpo.decisao === 'negar'));
  assert.equal(todas.aviso, 'Negadas.');
  assert.equal(planejarDecisao('aprova todas', [perm('a', 1), perg('q', 2, ['X', 'Y'])]).aviso, 'Aprovado. Falta mais uma.');
});

test('planejarDecisao: pergunta escolhe a opção; aprovar não responde pergunta', async () => {
  const { planejarDecisao } = await carregar();
  const q = perg('q1', 5, ['Next.js', 'Express']);
  assert.deepEqual(planejarDecisao('a segunda', [q]), { acoes: [{ sid: 's', id: 'q1', corpo: { respostas: { 'Qual?': 'Express' } } }], aviso: 'Respondido.' });
  assert.equal(planejarDecisao('aprova', [q]), null);
  assert.equal(planejarDecisao('aprova todas', [q]), null);
  // multiSelect não vai por voz
  assert.equal(planejarDecisao('a primeira', [perg('q2', 1, ['A', 'B'], 's', { multiSelect: true })]), null);
  // pergunta mais antiga que não bate não trava a permissão mais nova
  assert.equal(planejarDecisao('pode', [q, perm('p', 9)]).acoes[0].id, 'p');
});
