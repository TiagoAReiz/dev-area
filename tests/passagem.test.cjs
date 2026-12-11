const test = require('node:test');
const assert = require('node:assert/strict');
const carregar = () => import('../plugin/app/tela/lib/passagem.ts');

const ir = ['passa pro Jorel', 'Passa pro Jorel.', 'chama o Jorel', 'chama o jorel por favor', 'Jorel', 'oi Jorel', 'e aí Jorel', 'quero falar com o Jorel',
  'me passa o Jorel', 'passa a vez pro Jorel', 'joga pro Jorel', 'liga o Jorel', 'fala com o Jorel', 'manda pro Jorel', 'bota o Jorel',
  'passa pro Joel', 'chama o Jorge', 'passa pro Jorell', 'passa pro Jhorel', 'chama o Jorelzinho', 'passa pro jo rel', 'passar pro Jorel', 'cadê o Jorel'];
const naoIr = ['pergunta pro Jorel se isso está certo', 'o Jorel falou que o teste quebra', 'Jorge', 'chama o Jorge Amado pra mim hoje', 'passa pro Pedro', 'passa pro Taylor',
  'o jorel é bom em revisão de código então quero que você anote isso no quadro', '', 'volta pra Taylor'];

test('passagem: ida para o Jorel (variações e erros de transcrição)', async () => {
  const { reconhecerPassagem } = await carregar();
  for (const f of ir) assert.deepEqual(reconhecerPassagem(f, 'taylor'), { para: 'jorel' }, f);
});

test('passagem: frases que citam o Jorel ou outros nomes não trocam ninguém', async () => {
  const { reconhecerPassagem } = await carregar();
  for (const f of naoIr) assert.equal(reconhecerPassagem(f, 'taylor'), null, f);
  assert.equal(reconhecerPassagem('Jorge', 'taylor'), null);
});

test('passagem: já com o Jorel, "Jorel" e "passa pro Jorel" não fazem nada', async () => {
  const { reconhecerPassagem } = await carregar();
  assert.equal(reconhecerPassagem('Jorel', 'jorel'), null);
  assert.equal(reconhecerPassagem('chama o Jorel', 'jorel'), null);
});

test('passagem: de volta para a Taylor', async () => {
  const { reconhecerPassagem } = await carregar();
  for (const f of ['Jorel, passa pra Taylor', 'jorel passa pra taylor', 'volta pra Taylor', 'volta pra Tailor', 'passa pra Taylor', 'chama a Taylor', 'devolve pra Taylor',
    'valeu Jorel, volta pra Taylor', 'quero falar com a Taylor', 'passa pra Teilor', 'volta pra tai lor', 'bota a Taylor']) {
    assert.deepEqual(reconhecerPassagem(f, 'jorel'), { para: 'taylor' }, f);
  }
});

test('passagem: Taylor sozinha ou citada não tira o usuário do Jorel; com ela, "volta pra Taylor" não faz nada', async () => {
  const { reconhecerPassagem } = await carregar();
  assert.equal(reconhecerPassagem('Taylor', 'jorel'), null);
  assert.equal(reconhecerPassagem('a Taylor disse que o build quebrou então olha isso aqui comigo', 'jorel'), null);
  assert.equal(reconhecerPassagem('volta pra Taylor', 'taylor'), null);
  assert.equal(reconhecerPassagem(undefined, 'jorel'), null);
});

test('soChamaJorel: só o nome, no máximo três palavras', async () => {
  const { soChamaJorel } = await carregar();
  assert.equal(soChamaJorel('Jorel'), true);
  assert.equal(soChamaJorel('o Jorel'), true);
  assert.equal(soChamaJorel('Jorel Jorel'), true);
  assert.equal(soChamaJorel('Jorel olha isso aqui'), false);
  assert.equal(soChamaJorel(''), false);
});
