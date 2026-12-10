const test = require('node:test');
const assert = require('node:assert/strict');
// os testes nunca chamam o Gemini de verdade (a chave pode existir no ambiente do usuário)
delete process.env.GEMINI_API_KEY;
const os = require('node:os'); const fs = require('node:fs'); const path = require('node:path');

const MOTOR = path.join(__dirname, 'fixtures', 'motor-falso.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voz-taylor-'));

test('prepararFala: tira pontuação do fim, mantém ? e !, corta em frases e limita 800', async () => {
  const { prepararFala } = await import('../plugin/app/voz.mjs');
  assert.deepEqual(prepararFala('Oi, tudo bem? Estou ótimo! Feito.'), ['Oi, tudo bem?', 'Estou ótimo!', 'Feito']);
  assert.deepEqual(prepararFala('  Espera…   mais um;  '), ['Espera', 'mais um']);
  assert.deepEqual(prepararFala('Assim:'), ['Assim']);
  assert.deepEqual(prepararFala('  ... '), []);
  const longo = prepararFala('abcde. '.repeat(300));
  assert.ok(longo.join(' ').length <= 800);
});

test('caminhosTaylor e estado: sem instalação e com instalação', async () => {
  const { caminhosTaylor, Voz } = await import('../plugin/app/voz.mjs');
  const area = tmp();
  let c = caminhosTaylor(area);
  assert.equal(c.dir, path.join(area, 'voz', 'taylor'));
  assert.equal(c.instalada, false);
  assert.match(c.python, /python(\.exe)?$/);
  assert.match(c.ref, /referencia\.wav$/);
  assert.match(c.vosk, /vosk-model-small-pt-0\.3$/);
  assert.equal(new Voz(area).estado().taylor, false);
  assert.equal(new Voz(area).estado().motor, 'sistema');
  fs.mkdirSync(path.dirname(c.python), { recursive: true });
  fs.writeFileSync(c.python, ''); fs.writeFileSync(c.ref, '');
  c = caminhosTaylor(area);
  assert.equal(c.instalada, true);
  const v = new Voz(area);
  assert.equal(v.estado().taylor, true);
  assert.equal(v.estado().motor, 'taylor');
});

test('falar com motor falso devolve o WAV; erro cai no Piper; sem nada rejeita', async () => {
  const { Voz } = await import('../plugin/app/voz.mjs');
  const { PontePc } = await import('../plugin/app/pc.mjs');
  const area = tmp();
  const motor = new PontePc({ comando: [process.execPath, MOTOR], timeoutMs: 5000 });
  const v = new Voz(area, { motor });
  try {
    const wav = await v.falar('Oi, tudo bem? Feito.');
    assert.equal(wav.subarray(0, 4).toString(), 'RIFF');
    // erro do motor, sem Piper: rejeita com o erro do Piper
    await assert.rejects(v.falar('erro'), /Piper não instalado/);
  } finally { v.fechar(); }
  await assert.rejects(new Voz(tmp()).falar('oi'), /Piper não instalado/);
});

test('NOTA_VOZ traz a persona Taylor e a regra de perguntar falando', async () => {
  const { NOTA_VOZ } = await import('../plugin/app/voz.mjs');
  assert.match(NOTA_VOZ, /Taylor/);
  assert.match(NOTA_VOZ, /não use AskUserQuestion: pergunte falando/);
  assert.match(NOTA_VOZ, /"---"/);
});

test('taylor.py segue o contrato e só escreve JSON no stdout', () => {
  const py = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'app', 'voz', 'taylor.py'), 'utf8');
  for (const t of ['COQUI_TOS_AGREED', 'xtts_v2', '"pronto"', '"ping"', '"falar"', '"pong"', '"arquivo"', '"duracao"', 'sys.stderr']) assert.ok(py.includes(t), t);
  assert.ok(!/\bprint\(/.test(py), 'sem print');
});

test('transcrever pelo Gemini: monta o pedido, lê o texto, cai no modelo reserva e trata silêncio', async () => {
  const { Voz, modelosTranscricao } = await import('../plugin/app/voz.mjs');
  const os = require('node:os');
  const v = new Voz(fs.mkdtempSync(path.join(os.tmpdir(), 'stt-')));
  const antes = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(v.transcrever(Buffer.from('x')), /GEMINI_API_KEY/);
  process.env.GEMINI_API_KEY = 'chave-teste';
  try {
    const pedidos = [];
    const resposta = (status, corpo) => ({ ok: status === 200, status, json: async () => corpo });
    const falsa = async (url, op) => {
      pedidos.push({ url, op });
      if (pedidos.length === 1) return resposta(429, { error: { message: 'cota' } });
      return resposta(200, { candidates: [{ content: { parts: [{ text: ' abre o  Discord ' }] } }] });
    };
    assert.equal(await v.transcrever(Buffer.from('audio'), 'audio/webm;codecs=opus', { fetch: falsa }), 'abre o Discord');
    assert.equal(pedidos.length, 2);
    assert.ok(pedidos[0].url.includes(modelosTranscricao()[0]) && pedidos[1].url.includes(modelosTranscricao()[1]));
    assert.equal(pedidos[0].op.headers['x-goog-api-key'], 'chave-teste');
    const corpo = JSON.parse(pedidos[0].op.body);
    assert.equal(corpo.contents[0].parts[0].inline_data.mime_type, 'audio/webm');
    assert.equal(corpo.contents[0].parts[0].inline_data.data, Buffer.from('audio').toString('base64'));
    const silencio = async () => resposta(200, { candidates: [{ content: { parts: [{ text: '[silêncio]' }] } }] });
    assert.equal(await v.transcrever(Buffer.from('a'), 'audio/webm', { fetch: silencio }), '');
    assert.equal(v.estado().transcricao, true);
  } finally {
    if (antes === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = antes;
  }
});
