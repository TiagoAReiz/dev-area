const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');

// ---------------------------------------------------------------- servidor: Voz.reagir (voz.mjs)
const respostaTexto = (texto, status = 200) => new Response(JSON.stringify(status === 200
  ? { candidates: [{ content: { parts: [{ text: texto }] } }] }
  : { error: { code: status, status: 'RESOURCE_EXHAUSTED', message: 'quota exceeded', details: [{ retryDelay: '30s' }] } }), { status });

test('reagir: frase curta pelo modelo rápido do Gemini, com a instrução da Taylor e o pedido', async () => {
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    const { Voz, modelosReacao, INSTRUCAO_REACAO } = await import('../plugin/app/voz.mjs');
    assert.deepEqual(modelosReacao(), ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
    const v = new Voz(os.tmpdir(), { log() {} });
    const chamadas = [];
    const buscar = async (url, op) => { chamadas.push({ url, op, corpo: JSON.parse(op.body) }); return respostaTexto('**Beleza!** Vou olhar o login e já te falo.\n'); };
    const texto = await v.reagir({ pedido: '  arruma o bug   do login ', contexto: 'Pode falar.' }, { fetch: buscar });
    assert.equal(texto, 'Beleza! Vou olhar o login e já te falo.');
    assert.equal(chamadas.length, 1);
    assert.match(chamadas[0].url, /v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(chamadas[0].op.headers['x-goog-api-key'], 'falsa');
    assert.doesNotMatch(chamadas[0].url, /key=/, 'a chave vai no cabeçalho, não na URL');
    assert.equal(chamadas[0].corpo.systemInstruction.parts[0].text, INSTRUCAO_REACAO);
    const prompt = chamadas[0].corpo.contents[0].parts[0].text;
    assert.match(prompt, /Pedido do usuário: arruma o bug do login/);
    assert.match(prompt, /Pode falar\./);
  } finally { delete process.env.GEMINI_API_KEY; }
});

test('reagir (progresso): manda as atividades e usa a instrução de aviso; sem atividades não chama', async () => {
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    const { Voz, INSTRUCAO_PROGRESSO } = await import('../plugin/app/voz.mjs');
    const v = new Voz(os.tmpdir(), { log() {} });
    const chamadas = [];
    const buscar = async (url, op) => { chamadas.push(JSON.parse(op.body)); return respostaTexto('Tô rodando os testes agora.'); };
    assert.equal(await v.reagir({ pedido: 'x', tipo: 'progresso', atividades: [] }, { fetch: buscar }), null);
    assert.equal(chamadas.length, 0);
    const lista = Array.from({ length: 14 }, (_, i) => `Terminal: passo ${i}`);
    assert.equal(await v.reagir({ pedido: 'roda os testes', tipo: 'progresso', atividades: lista }, { fetch: buscar }), 'Tô rodando os testes agora.');
    assert.equal(chamadas[0].systemInstruction.parts[0].text, INSTRUCAO_PROGRESSO);
    const prompt = chamadas[0].contents[0].parts[0].text;
    assert.match(prompt, /- Terminal: passo 13/);
    assert.doesNotMatch(prompt, /passo 3\b/, 'só as últimas atividades vão');
  } finally { delete process.env.GEMINI_API_KEY; }
});

test('reagir: cota no primeiro modelo cai no reserva e pausa o primeiro, sem marcar a voz como sem cota', async () => {
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    const { Voz } = await import('../plugin/app/voz.mjs');
    const logs = [];
    const v = new Voz(os.tmpdir(), { log: (m) => logs.push(m) });
    const urls = [];
    const buscar = async (url) => { urls.push(url); return /3\.5-flash-lite/.test(url) ? respostaTexto('', 429) : respostaTexto('Certo, já vejo.'); };
    assert.equal(await v.reagir({ pedido: 'oi' }, { fetch: buscar }), 'Certo, já vejo.');
    assert.equal(urls.length, 2);
    assert.match(logs.join('\n'), /3\.5-flash-lite falhou: cota/);
    urls.length = 0;
    assert.equal(await v.reagir({ pedido: 'oi de novo' }, { fetch: buscar }), 'Certo, já vejo.');
    assert.deepEqual(urls.map((u) => /3\.1-flash-lite/.test(u)), [true], 'o modelo sem cota fica pulado');
    assert.equal(v.geminiSemCotaAte(), null);
    assert.equal(v.estado().motor, 'gemini');
  } finally { delete process.env.GEMINI_API_KEY; }
});

test('reagir: nunca lança; sem chave, sem pedido, erro ou resposta vazia -> null', async () => {
  const { Voz } = await import('../plugin/app/voz.mjs');
  const v = new Voz(os.tmpdir(), { log() {} });
  let chamou = false;
  assert.equal(await v.reagir({ pedido: 'oi' }, { fetch: async () => { chamou = true; return respostaTexto('x'); } }), null);
  assert.equal(chamou, false, 'sem GEMINI_API_KEY não chama');
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    assert.equal(await v.reagir({ pedido: '   ' }, { fetch: async () => respostaTexto('x') }), null);
    assert.equal(await v.reagir({ pedido: 'oi' }, { fetch: async () => { throw new Error('rede caiu'); } }), null);
    assert.equal(await v.reagir({ pedido: 'oi' }, { fetch: async () => respostaTexto('   ') }), null);
  } finally { delete process.env.GEMINI_API_KEY; }
});

test('limparReacao: uma linha, sem markdown/aspas/rótulo, cortada no fim de frase', async () => {
  const { limparReacao } = await import('../plugin/app/voz.mjs');
  assert.equal(limparReacao('Taylor: "Beleza, **vou ver**."'), 'Beleza, vou ver.');
  assert.equal(limparReacao('Linha um.\nLinha dois.'), 'Linha um. Linha dois.');
  const longo = `${'Vou olhar o código com calma agora. '.repeat(10)}`;
  const curto = limparReacao(longo);
  assert.ok(curto.length <= 240);
  assert.match(curto, /\.$/);
});

// ---------------------------------------------------------------- tela: criarVoz (tela/lib/voz.ts)
async function montar({ reacao = 'Beleza, vou olhar isso.', progresso = 'Tô mexendo no código agora.', estadoVoz = { gemini: true, motor: 'gemini' }, sessao = 's1' } = {}) {
  globalThis.document = { addEventListener() {}, removeEventListener() {} };
  const falas = []; const reagir = [];
  globalThis.fetch = async (url, op) => {
    if (url === '/api/voz/falar') { falas.push(JSON.parse(op.body).texto); return new Response('', { status: 500 }); }
    if (url === '/api/voz/reagir') {
      const corpo = JSON.parse(op.body); reagir.push(corpo);
      const texto = corpo.tipo === 'progresso' ? progresso : reacao;
      return new Response(JSON.stringify({ texto }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  const botao = () => ({ classList: { toggle() {} }, setAttribute() {}, title: '', textContent: '', disabled: false });
  const { criarVoz } = await import('../plugin/app/tela/lib/voz.ts');
  const entrada = { value: '', dispatchEvent() {} };
  const v = criarVoz({
    entrada, enviar() {}, toast() {}, sessaoId: () => sessao,
    api: async () => estadoVoz, botaoMic: botao(), botaoConversa: botao(), botaoLer: botao(),
  });
  await new Promise((r) => setImmediate(r)); // /api/voz respondeu
  v.estado.conversa = true;
  return { v, falas, reagir, entrada };
}
const espera = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

test('tela: ao enviar na conversa por voz, a Taylor fala a reação do Gemini antes da resposta do agente', async () => {
  const { v, falas, reagir } = await montar();
  v.aoPedido('arruma o bug do login');
  await espera();
  assert.equal(reagir.length, 1);
  assert.equal(reagir[0].tipo, 'inicio');
  assert.equal(reagir[0].pedido, 'arruma o bug do login');
  assert.deepEqual(falas, ['Beleza, vou olhar isso.']);
  assert.equal(v.estado.turnoAcabou, false, 'o turno está em andamento');
  v.aoEvento({ k: 'texto', texto: 'Corrigi o login.' });
  v.aoEvento({ k: 'fim', ok: true });
  await espera();
  assert.deepEqual(falas, ['Beleza, vou olhar isso.', 'Corrigi o login.']);
  assert.equal(v.estado.turno, null);
  v.destruir();
});

test('tela: sem reação do Gemini usa uma frase de reserva; fora da conversa por voz não reage', async () => {
  const { v, falas, reagir } = await montar({ reacao: null });
  v.aoPedido('que horas são?');
  await espera();
  assert.equal(falas.length, 1);
  assert.match(falas[0], /vou ver|deixa comigo|começando/i);
  v.aoEvento({ k: 'fim', ok: true });
  v.estado.conversa = false;
  v.aoPedido('outra coisa');
  await espera();
  assert.equal(reagir.length, 1);
  v.destruir();
});

test('tela: resposta que chega antes da reação descarta a reação; envio que falhou também', async () => {
  const { v, falas } = await montar();
  v.aoPedido('oi');
  v.aoEvento({ k: 'texto', texto: 'Oi! Tudo certo.' });
  v.aoEvento({ k: 'fim', ok: true });
  await espera();
  assert.deepEqual(falas, ['Oi! Tudo certo.']);
  falas.length = 0;
  v.aoPedido('faz isso');
  v.cancelarPedido();
  await espera();
  assert.deepEqual(falas, []);
  v.destruir();
});

test('tela: trabalho longo em silêncio ganha avisos curtos do que o agente está fazendo, com limite', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const { v, falas, reagir } = await montar();
  v.aoPedido('roda os testes e corrige o que quebrar');
  await espera();
  assert.equal(falas.length, 1, 'reação inicial');
  v.aoEvento({ k: 'ferramenta', nome: 'Bash', rotulo: 'Terminal', resumo: 'Roda os testes' });
  v.aoEvento({ k: 'ferramenta', nome: 'AskUserQuestion', tipo: 'oculta', resumo: '' });
  v.aoEvento({ k: 'ferramenta', nome: 'TodoWrite', tipo: 'plano', resumo: '1/3', detalhe: JSON.stringify([{ texto: 'Ler', status: 'completed' }, { texto: 'Corrigir o teste do login', status: 'in_progress' }]) });
  t.mock.timers.tick(15_000); await espera();
  assert.equal(reagir.length, 1, 'antes de 20 s de silêncio não avisa');
  t.mock.timers.tick(6_000); await espera();
  assert.equal(reagir.length, 2);
  assert.equal(reagir[1].tipo, 'progresso');
  assert.deepEqual(reagir[1].atividades, ['Terminal: Roda os testes', 'Plano: agora "Corrigir o teste do login" (1/3 feitos)']);
  assert.deepEqual(falas, ['Beleza, vou olhar isso.', 'Tô mexendo no código agora.']);
  // sem atividade nova, não repete
  t.mock.timers.tick(60_000); await espera();
  assert.equal(reagir.length, 2);
  // esperando você (pergunta/permissão): não avisa
  v.aoEvento({ k: 'ferramenta', nome: 'Edit', rotulo: 'Editar', resumo: 'login.ts' });
  v.aoEvento({ k: 'permissao', id: 'p1' }); // ela avisa da permissão na tela (fala do turno)
  await espera();
  t.mock.timers.tick(60_000); await espera();
  assert.equal(reagir.length, 2);
  v.aoEvento({ k: 'resposta', id: 'p1' });
  t.mock.timers.tick(3_000); await espera();
  assert.equal(reagir.length, 3);
  // no máximo 4 avisos por pedido
  for (let i = 0; i < 6; i++) { v.aoEvento({ k: 'ferramenta', nome: 'Read', rotulo: 'Ler', resumo: `a${i}.ts` }); t.mock.timers.tick(41_000); await espera(); }
  assert.equal(reagir.filter((r) => r.tipo === 'progresso').length, 4);
  v.aoEvento({ k: 'fim', ok: true });
  assert.equal(v.estado.turno, null);
  v.destruir();
});

test('tela: sem cota/sem Gemini não pede avisos de progresso; trocar de conversa encerra o pedido', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 });
  const { v, reagir } = await montar({ estadoVoz: { gemini: true, motor: 'piper', piper: true, geminiSemCotaAte: new Date(Date.now() + 3600e3).toISOString() } });
  v.aoPedido('faz um negócio grande');
  await espera();
  v.aoEvento({ k: 'ferramenta', nome: 'Bash', rotulo: 'Terminal', resumo: 'build' });
  t.mock.timers.tick(30_000); await espera();
  assert.equal(reagir.filter((r) => r.tipo === 'progresso').length, 0);
  v.destruir();

  const m = await montar();
  m.v.aoPedido('x');
  await espera();
  assert.ok(m.v.estado.turno);
  m.v.estado.turno.sessao = 'outra';
  t.mock.timers.tick(3_000); await espera();
  assert.equal(m.v.estado.turno, null);
  m.v.destruir();
});
