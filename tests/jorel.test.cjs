const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const carregar = () => import('../plugin/app/jorel.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jorel-'));

test('persona: pt-BR, mentor, não escreve a parte central, modos e caderno', async () => {
  const { instrucoesDoJorel, MODOS_JOREL } = await carregar();
  const t = instrucoesDoJorel({ pasta: 'C:/proj', modo: 'socratico', dados: 'C:/dados' });
  assert.match(t, /JOREL/);
  assert.match(t, /NÃO escreva a parte central/);
  assert.match(t, /TODO\(human\)/);
  assert.match(t, /jorel_mostrar/);
  assert.match(t, /Modo atual: socratico/);
  assert.match(t, /caderno\.md/);
  assert.deepEqual(Object.keys(MODOS_JOREL), ['normal', 'revisar', 'socratico', 'explicar', 'todo']);
});

test('caderno: cria jorel/caderno.md só quando anota, só acrescenta, e só nessa pasta', async () => {
  const { anotarNoCaderno, lerCaderno, reescreverCaderno, arquivoDoCaderno } = await carregar();
  const dados = tmp();
  assert.equal(lerCaderno(dados), '');
  assert.equal(fs.existsSync(path.join(dados, 'jorel')), false);
  const agora = new Date('2026-12-11T10:00:00Z');
  anotarNoCaderno('fraco', 'closures em loops', { dados, agora });
  anotarNoCaderno('pergunta', 'por que useEffect roda duas vezes?\nResposta: StrictMode', { dados, agora });
  const t = lerCaderno(dados);
  assert.equal(arquivoDoCaderno(dados), path.join(dados, 'jorel', 'caderno.md'));
  assert.match(t, /^# Caderno do Jorel/);
  assert.match(t, /- 2026-12-11 · Está fraco: closures em loops/);
  assert.match(t, /Pergunta de retenção: por que useEffect[^\n]*\n {2}Resposta: StrictMode/);
  assert.throws(() => anotarNoCaderno('fraco', '   ', { dados }), /nada para anotar/);
  assert.throws(() => reescreverCaderno('', { dados }), /vazio/);
  reescreverCaderno('# Novo\n- ok', { dados });
  assert.equal(lerCaderno(dados), '# Novo\n- ok\n');
  assert.deepEqual(fs.readdirSync(dados), ['jorel']);
});

test('resumoDePassagem: 3 a 6 linhas com pedidos e última resposta; ignora relatórios de agentes como pedido', async () => {
  const { resumoDePassagem } = await carregar();
  const evs = [
    { k: 'user', texto: 'refatora o parser' },
    { k: 'texto', texto: 'Feito o primeiro passo.' },
    { k: 'user', texto: '🤖 Agente x terminou', origem: 'agente' },
    { k: 'user', texto: 'agora os testes' },
    { k: 'texto', texto: 'Rodei os testes e passaram.\n---\ndetalhe só na tela' },
  ];
  const r = resumoDePassagem(evs);
  const linhas = r.split('\n');
  assert.ok(linhas.length >= 2 && linhas.length <= 6);
  assert.match(r, /refatora o parser \| agora os testes/);
  assert.match(r, /Taylor respondeu por último: Rodei os testes e passaram\.$/m);
  assert.doesNotMatch(r, /detalhe só na tela/);
  assert.match(r, /Agentes recentes: Agente x terminou/);
  assert.match(resumoDePassagem([]), /ainda não tinham conversado/);
});

// sessões falsas: o suficiente para testar a passagem de bastão sem subir o Claude
function falsas() {
  const mapa = new Map();
  const nova = (meta) => {
    const s = {
      meta: { atualizada: Date.now(), ...meta }, enviadas: [], registros: [], evs: [],
      eventos() { return this.evs; }, salvarMeta() {}, registrar(e) { this.registros.push(e); },
      publica() { return { id: this.meta.id, jorel: !!this.meta.jorel }; },
      enviar(m) { this.enviadas.push(m); }, async configurar({ arquivada }) { this.meta.arquivada = arquivada; },
    };
    mapa.set(meta.id, s); return s;
  };
  const sessoes = {
    pegar: (id) => mapa.get(id),
    principal: () => [...mapa.values()].find((s) => s.meta.principal && !s.meta.jorel) || null,
    jorelAtivo: () => [...mapa.values()].find((s) => s.meta.jorel && !s.meta.arquivada) || null,
    async criarJorel({ pasta }) { return nova({ id: `j${mapa.size}`, jorel: true, pasta }); },
  };
  return { sessoes, nova };
}

test('passarParaJorel: cria um só, manda o contexto como 1ª mensagem, com a nota de voz do Jorel', async () => {
  const { passarParaJorel, NOTA_VOZ_JOREL } = await carregar();
  const { sessoes, nova } = falsas();
  const taylor = nova({ id: 't1', principal: true, pasta: path.resolve('/proj/a') });
  taylor.evs = [{ k: 'user', texto: 'olha o login' }, { k: 'texto', texto: 'Vou olhar.' }];
  const r1 = await passarParaJorel({ sessoes, de: 't1' });
  assert.equal(r1.criado, true);
  const j = sessoes.jorelAtivo();
  assert.equal(j.meta.pasta, path.resolve('/proj/a'));
  assert.equal(j.meta.bastaoDe, 't1');
  assert.equal(j.enviadas.length, 1);
  assert.equal(j.enviadas[0].origem, 'bastao');
  assert.match(j.enviadas[0].conteudo[0].text, /Contexto da passagem \(de Taylor\)[\s\S]*olha o login[\s\S]*Cumprimente/);
  assert.equal(j.notaPendente, NOTA_VOZ_JOREL);
  // chamar de novo reaproveita o mesmo Jorel (no máximo um ativo)
  const r2 = await passarParaJorel({ sessoes, de: 't1' });
  assert.equal(r2.criado, false);
  assert.equal(j.enviadas.length, 2);
  // pasta explícita diferente: arquiva o antigo e cria outro
  const r3 = await passarParaJorel({ sessoes, de: 't1', pasta: '/proj/b' });
  assert.equal(r3.criado, true);
  assert.equal(j.meta.arquivada, true);
  assert.equal(sessoes.jorelAtivo().meta.pasta, path.resolve('/proj/b'));
  await assert.rejects(passarParaJorel({ sessoes, de: sessoes.jorelAtivo().meta.id }), /já está com o Jorel/);
});

test('volta: o Jorel escreve o relatório e a Taylor o recebe como mensagem; no meio de um turno espera terminar', async () => {
  const { passarParaJorel, passarParaTaylor, entregarRelatorio, PEDIDO_RELATORIO } = await carregar();
  const { sessoes, nova } = falsas();
  const taylor = nova({ id: 't1', principal: true, pasta: '/p' });
  await passarParaJorel({ sessoes, de: 't1' });
  const j = sessoes.jorelAtivo();
  assert.deepEqual(passarParaTaylor({ sessoes, de: j.meta.id }), { principal: 't1' });
  assert.equal(j.enviadas.at(-1).conteudo[0].text, PEDIDO_RELATORIO);
  // fim do turno do relatório: entrega à Taylor
  j.evs = [{ k: 'user', texto: 'pedido', origem: 'bastao' }, { k: 'texto', texto: 'Fizemos X e decidimos Y.' }];
  assert.equal(entregarRelatorio({ sessoes, jorel: j }), true);
  const m = taylor.enviadas.at(-1);
  assert.equal(m.origem, 'jorel');
  assert.match(m.conteudo[0].text, /Jorel devolveu o bastão[\s\S]*Fizemos X e decidimos Y\./);
  assert.equal(entregarRelatorio({ sessoes, jorel: j }), false); // não entrega duas vezes
  // volta no meio de um turno: o relatório é pedido quando o turno atual acabar
  j.meta.status = 'trabalhando';
  const antes = j.enviadas.length;
  passarParaTaylor({ sessoes, de: j.meta.id });
  assert.equal(j.enviadas.length, antes);
  assert.equal(entregarRelatorio({ sessoes, jorel: j }), false);
  assert.equal(j.enviadas.length, antes + 1);
  assert.throws(() => passarParaTaylor({ sessoes, de: 't1' }), /não é a do Jorel/);
});

test('ferramentas do Jorel: jorel_mostrar registra o trecho; modo e caderno funcionam', async () => {
  const { ferramentasDeJorel } = await carregar();
  const dados = tmp();
  const registros = []; const mudancas = [];
  const sessao = { registrar: (e) => registros.push(e), mudar: (m) => mudancas.push(m) };
  const ferr = Object.fromEntries(ferramentasDeJorel({ sessao, dados }).map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(ferr).sort(), ['jorel_caderno_anotar', 'jorel_caderno_ler', 'jorel_caderno_reescrever', 'jorel_modo', 'jorel_mostrar']);
  const r = await ferr.jorel_mostrar.handler({ arquivo: 'src/a.ts', linha: 12, antes: 'let a = 1', depois: 'const a = 1' }, {});
  assert.match(r.content[0].text, /painel/);
  assert.equal(registros[0].k, 'trecho');
  assert.equal(registros[0].arquivo, 'src/a.ts');
  assert.equal(registros[0].linha, 12);
  assert.equal(registros[0].depois, 'const a = 1');
  assert.equal((await ferr.jorel_mostrar.handler({ arquivo: 'x' }, {})).isError, true);
  await ferr.jorel_modo.handler({ modo: 'revisar' }, {});
  assert.deepEqual(mudancas, [{ jorelModo: 'revisar' }]);
  assert.match((await ferr.jorel_caderno_ler.handler({}, {})).content[0].text, /vazio/);
  await ferr.jorel_caderno_anotar.handler({ secao: 'dominado', texto: 'async/await' }, {});
  assert.match((await ferr.jorel_caderno_ler.handler({}, {})).content[0].text, /Domina: async\/await/);
});

test('painel embutível: frame-ancestors só self, VS Code, 127.0.0.1/localhost e o host ts.net do usuário', async () => {
  const { cabecalhosDoPainelJorel } = await carregar();
  const c = cabecalhosDoPainelJorel('127.0.0.1:4848')['content-security-policy'];
  assert.equal(c, "frame-ancestors 'self' vscode-webview: http://127.0.0.1:* http://localhost:*");
  assert.match(cabecalhosDoPainelJorel('pc.tail1234.ts.net')['content-security-policy'], /https:\/\/pc\.tail1234\.ts\.net$/);
  assert.doesNotMatch(cabecalhosDoPainelJorel('evil.example.com')['content-security-policy'], /evil/);
  assert.doesNotMatch(c, /\/\/\*|\*\./); // só curinga de porta, nunca de host
});

test('voz do Jorel: voz própria + estilo caipira; env e config mandam; Taylor segue Kore sem estilo', async () => {
  const { perfilDeVoz, ESTILO_JOREL_PADRAO, VOZ_JOREL_PADRAO, VOZ_GEMINI, instrucaoDeLeitura, INSTRUCAO_LEITOR } = await import('../plugin/app/voz.mjs');
  const j = perfilDeVoz('jorel', {}, {});
  assert.equal(j.voz, VOZ_JOREL_PADRAO); assert.notEqual(j.voz, VOZ_GEMINI);
  assert.match(j.estilo, /caipira/);
  assert.equal(ESTILO_JOREL_PADRAO, j.estilo);
  assert.equal(perfilDeVoz('jorel', { jorel: { voz: 'Charon', estilo: 'X' } }, {}).voz, 'Charon');
  assert.equal(perfilDeVoz('jorel', { jorel: { voz: 'Charon' } }, { DEV_AREA_JOREL_VOZ: 'Puck' }).voz, 'Puck');
  assert.equal(perfilDeVoz('jorel', {}, { DEV_AREA_JOREL_ESTILO: 'calmo' }).estilo, 'calmo');
  assert.deepEqual(perfilDeVoz('taylor'), { personagem: 'taylor', voz: VOZ_GEMINI, estilo: '' });
  assert.equal(instrucaoDeLeitura(perfilDeVoz('taylor')), INSTRUCAO_LEITOR);
  assert.match(instrucaoDeLeitura(j), /palavra por palavra[\s\S]*caipira/); // continua lendo literalmente + sotaque
});

test('Live do Jorel: setup com a voz e a instrução de sotaque; cache separado por voz', async () => {
  process.env.GEMINI_API_KEY = 'falsa';
  try {
    const { Voz, MODELO_GEMINI_VOZ, VOZ_JOREL_PADRAO } = await import('../plugin/app/voz.mjs');
    const enviados = [];
    class Ws {
      constructor() { this.ev = {}; setTimeout(() => this.d('open', {}), 0); }
      addEventListener(n, f) { (this.ev[n] ||= []).push(f); }
      d(n, e) { for (const f of this.ev[n] || []) f(e); }
      m(o) { this.d('message', { data: JSON.stringify(o) }); }
      send(b) { const x = JSON.parse(b); enviados.push(x); setTimeout(() => {
        if (x.setup) return this.m({ setupComplete: {} });
        this.m({ serverContent: { modelTurn: { parts: [{ inlineData: { data: Buffer.from([1, 2]).toString('base64') } }] } } });
        this.m({ serverContent: { turnComplete: true } });
      }, 0); }
      close() {}
    }
    const v = new Voz(os.tmpdir());
    const f = await v.fluxoGemini('Bom dia.', MODELO_GEMINI_VOZ, { WebSocket: Ws, voz: 'jorel' });
    for await (const _ of f);
    const setup = enviados[0].setup;
    assert.equal(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, VOZ_JOREL_PADRAO);
    assert.match(setup.systemInstruction.parts[0].text, /sotaque caipira/);
    assert.match(setup.systemInstruction.parts[0].text, /palavra por palavra/);
    assert.match(enviados[1].clientContent.turns[0].parts[0].text, /Bom dia\.$/); // o texto segue literal
    // Taylor: sem estilo
    enviados.length = 0;
    const g = await v.fluxoGemini('Oi.', MODELO_GEMINI_VOZ, { WebSocket: Ws });
    for await (const _ of g);
    assert.doesNotMatch(enviados[0].setup.systemInstruction.parts[0].text, /caipira/);
    assert.equal(enviados[0].setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Kore');
  } finally { delete process.env.GEMINI_API_KEY; }
});
