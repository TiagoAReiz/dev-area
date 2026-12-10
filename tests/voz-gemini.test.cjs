const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');

// SSE falso do streamGenerateContent: cada evento traz um pedaço de PCM em base64
function respostaSse(pedacos, { status = 200 } = {}) {
  const corpo = pedacos.map((b) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16; rate=24000', data: Buffer.from(b).toString('base64') } }] } }] })}\r\n\r\n`).join('');
  return new Response(status === 200 ? corpo : JSON.stringify({ error: { message: 'quota' } }), { status });
}

test('fluxoGemini: usa o TTS (lê o texto como veio), entrega o PCM em amostras inteiras e cai no modelo reserva', async () => {
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    const { Voz, MODELO_GEMINI_VOZ } = await import('../plugin/app/voz.mjs');
    assert.match(MODELO_GEMINI_VOZ, /tts/);
    const v = new Voz(os.tmpdir());
    const chamadas = [];
    const buscar = async (url, op) => { chamadas.push({ url, corpo: JSON.parse(op.body) }); return respostaSse([[1, 2, 3], [4, 5, 6]]); };
    const fluxo = await v.fluxoGemini('Oi, tudo bem?', 'modelo-x', { fetch: buscar });
    const pedacos = []; for await (const p of fluxo) pedacos.push(...p);
    assert.deepEqual(pedacos, [1, 2, 3, 4, 5, 6]);
    assert.match(chamadas[0].url, /models\/modelo-x:streamGenerateContent\?alt=sse/);
    assert.equal(chamadas[0].corpo.contents[0].parts[0].text, 'Oi, tudo bem?');
    await assert.rejects(v.fluxoGemini('oi', 'm', { fetch: async () => respostaSse([], { status: 429 }) }), /quota/);
    await assert.rejects(v.fluxoGemini('oi', 'm', { fetch: async () => respostaSse([]) }), /não gerou áudio/);
  } finally { delete process.env.GEMINI_API_KEY; }
});
