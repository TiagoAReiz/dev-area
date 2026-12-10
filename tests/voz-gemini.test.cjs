const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');

// SSE falso do streamGenerateContent: cada evento traz um pedaço de PCM em base64
function respostaSse(pedacos, { status = 200 } = {}) {
  const corpo = pedacos.map((b) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/l16; rate=24000', data: Buffer.from(b).toString('base64') } }] } }] })}\r\n\r\n`).join('');
  return new Response(status === 200 ? corpo : JSON.stringify({ error: { message: 'quota' } }), { status });
}

test('fluxoGemini (TTS): usa o TTS (lê o texto como veio), entrega o PCM em amostras inteiras e cai no modelo reserva', async () => {
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    const { Voz, MODELOS_GEMINI_TTS } = await import('../plugin/app/voz.mjs');
    assert.match(MODELOS_GEMINI_TTS[0], /tts/);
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

// WebSocket falso do Gemini Live: responde setupComplete, depois áudio + transcrição, ou fecha com um motivo
function wsFalso({ pedacos = [], transcricao = '', fecharCom = null, enviados = [] } = {}) {
  return class {
    constructor(url) {
      this.url = url; this.ev = {};
      setTimeout(() => this.disparar('open', {}), 0);
    }
    addEventListener(n, f) { (this.ev[n] ||= []).push(f); }
    disparar(n, e) { for (const f of this.ev[n] || []) f(e); }
    msg(o) { this.disparar('message', { data: JSON.stringify(o) }); }
    send(bruto) {
      const m = JSON.parse(bruto); enviados.push(m);
      setTimeout(() => {
        if (fecharCom) return this.disparar('close', { code: 1011, reason: fecharCom });
        if (m.setup) return this.msg({ setupComplete: {} });
        for (const b of pedacos) this.msg({ serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.from(b).toString('base64') } }] } } });
        if (transcricao) this.msg({ serverContent: { outputTranscription: { text: transcricao } } });
        this.msg({ serverContent: { turnComplete: true } });
      }, 0);
    }
    close() {}
  };
}

test('fluxoLive: motor principal é o gemini-4-live, com instrução de só ler o texto e temperatura baixa', async () => {
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    const { Voz, MODELO_GEMINI_VOZ, MODELOS_GEMINI_VOZ, INSTRUCAO_LEITOR } = await import('../plugin/app/voz.mjs');
    assert.equal(MODELO_GEMINI_VOZ, 'gemini-4-live');
    assert.match(MODELOS_GEMINI_VOZ[1], /native-audio/);
    assert.match(MODELOS_GEMINI_VOZ.at(-1), /tts/);
    const enviados = []; let transc = null;
    const v = new Voz(os.tmpdir());
    const fluxo = await v.fluxoGemini('Oi, tudo bem?', MODELO_GEMINI_VOZ, { WebSocket: wsFalso({ pedacos: [[1, 2, 3], [4, 5, 6]], transcricao: 'Oi, tudo bem?', enviados }), aoTranscrever: (t) => { transc = t; } });
    const pedacos = []; for await (const p of fluxo) pedacos.push(...p);
    assert.deepEqual(pedacos, [1, 2, 3, 4, 5, 6]);
    assert.equal(enviados[0].setup.model, 'models/gemini-4-live');
    assert.equal(enviados[0].setup.systemInstruction.parts[0].text, INSTRUCAO_LEITOR);
    assert.ok(enviados[0].setup.generationConfig.temperature <= 0.2);
    assert.match(enviados[1].clientContent.turns[0].parts[0].text, /Oi, tudo bem\?$/);
    assert.equal(transc, 'Oi, tudo bem?');
  } finally { delete process.env.GEMINI_API_KEY; }
});

test('cota esgotada: loga uma vez, pula o modelo até o retryDelay e o estado avisa até quando', async () => {
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    const { Voz, MODELOS_GEMINI_VOZ, analisarErroGemini } = await import('../plugin/app/voz.mjs');
    assert.equal(analisarErroGemini({ message: 'You exceeded your current quota' }).cota, true);
    assert.equal(analisarErroGemini({ message: 'x', retryDelay: '30s', status: 429 }).ms, 30_000);
    assert.equal(analisarErroGemini({ message: 'falha de conexão' }).cota, false);
    let agora = 1_000_000; const logs = []; let conexoes = 0; let fetches = 0;
    const v = new Voz(os.tmpdir(), { log: (m) => logs.push(m), agora: () => agora });
    const Ws = wsFalso({ fecharCom: 'You exceeded your current quota, please check your plan. Quota exceeded for metric: x, limit: 10' });
    const op = {
      WebSocket: class extends Ws { constructor(u) { super(u); conexoes++; } },
      fetch: async () => { fetches++; return new Response(JSON.stringify({ error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'quota', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '30s' }] } }), { status: 429 }); },
    };
    assert.equal(await v.falarFluxo('Uma resposta qualquer.', op), null);
    assert.equal(conexoes, 2); assert.equal(fetches, 2);
    assert.equal(logs.length, MODELOS_GEMINI_VOZ.length);
    assert.ok(logs.every((l) => /voz: Gemini .+ falhou: cota/.test(l) && !/falsa/.test(l)), logs.join('\n'));
    assert.ok(v.estado().geminiSemCotaAte, 'estado avisa até quando');
    assert.notEqual(v.estado().motor, 'gemini');
    // dentro da pausa: não tenta de novo nem loga
    assert.equal(await v.falarFluxo('Outra.', op), null);
    assert.equal(conexoes, 2); assert.equal(fetches, 2); assert.equal(logs.length, MODELOS_GEMINI_VOZ.length);
    // passou o retryDelay dos TTS (30 s), mas não a 1 h padrão dos Live: só os TTS voltam, e o log repetido fica quieto
    agora += 31_000;
    assert.equal(await v.falarFluxo('Mais uma.', op), null);
    assert.equal(conexoes, 2); assert.equal(fetches, 4); assert.equal(logs.length, MODELOS_GEMINI_VOZ.length);
    agora += 60 * 60_000;
    await v.falarFluxo('De novo.', op);
    assert.equal(conexoes, 4);
  } finally { delete process.env.GEMINI_API_KEY; }
});
