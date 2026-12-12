'use strict';
// Registro de MCPs: validação, segredos (${VAR}, .env, mascaramento), escopo por destino/tipo, pendente -> ligado só com ok, "Testar".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'plugin', 'app');
const reg = () => import(pathToFileURL(path.join(APP, 'mcp-registro.mjs')).href);
const ctx = () => import(pathToFileURL(path.join(APP, 'contexto-agentes.mjs')).href);
const FIXTURE = path.join(__dirname, 'fixtures', 'mcp-stdio-teste.cjs');
const SEGREDO = 'valor-super-secreto-123';

const area = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-area-'));
const ok = { usuario: true, texto: 'pode ligar' };
const stdio = (extra = {}) => ({ tipo: 'stdio', comando: 'npx', args: ['-y', '@acme/mcp@1.2.3'], env: { ACME_TOKEN: '${ACME_TOKEN}' }, origem: 'oficial:Acme', fonte: 'https://acme.com/docs/mcp', ...extra });

test('validação: comando vazio, segredo literal, escopo inválido, elevação, shell, url http', async () => {
  const { validarEntrada, ErroMcp } = await reg();
  const rejeita = (nome, e, re) => assert.throws(() => validarEntrada(nome, e), (x) => x instanceof ErroMcp && re.test(x.message), JSON.stringify(e));
  rejeita('a', { tipo: 'stdio', comando: '  ' }, /comando vazio/);
  rejeita('a', { tipo: 'stdio' }, /comando vazio/);
  rejeita('a', stdio({ env: { ACME_TOKEN: 'abc123' } }), /segredo|referência/);
  rejeita('a', stdio({ env: { QUALQUER: 'ghp_' + 'a'.repeat(30) } }), /parece um segredo/);
  rejeita('a', stdio({ args: ['--api-key=abc123'] }), /segredo literal/);
  rejeita('a', stdio({ escopo: { todos: true } }), /escopo inválido/);
  rejeita('a', stdio({ escopo: { agentes: 'sim' } }), /escopo\.agentes inválido/);
  rejeita('a', stdio({ escopo: { agentes: ['Q A!'] } }), /tipos de agente/);
  rejeita('a', stdio({ comando: 'sudo' }), /privilégio/);
  rejeita('a', stdio({ comando: 'bash', args: ['-c', 'x'] }), /shell/);
  rejeita('a', stdio({ comando: 'npx foo' }), /só o executável/);
  rejeita('A!', stdio(), /nome inválido/);
  rejeita('dev-area-tela', stdio(), /reservado/);
  rejeita('a', { tipo: 'http', url: 'http://exemplo.com/mcp' }, /https/);
  rejeita('a', { tipo: 'http', url: 'https://x.com/mcp?token=abc123' }, /segredo literal/);
  rejeita('a', { tipo: 'http', url: 'https://x.com/mcp', headers: { Authorization: 'Bearer abc' } }, /segredo|referência/);
  rejeita('a', { tipo: 'sse', comando: 'npx', url: 'https://x.com' }, /usam "url"/);
  rejeita('a', stdio({ origem: 'qualquer coisa' }), /origem/);
  rejeita('a', stdio({ pendente: true, ligado: true }), /pendente não pode nascer ligada/);
  const v = validarEntrada('acme', stdio({ headers: undefined }));
  assert.deepEqual(v.entrada.variaveis, ['ACME_TOKEN']);
  assert.deepEqual(v.entrada.escopo, { taylor: false, agentes: false, jorel: false });
  assert.ok(validarEntrada('http-ok', { tipo: 'http', url: 'https://x.com/mcp', headers: { Authorization: 'Bearer ${X_TOKEN}' } }).entrada.variaveis.includes('X_TOKEN'));
});

test('validação: avisa versão não fixada; aceita fixada', async () => {
  const { validarEntrada } = await reg();
  assert.match(validarEntrada('a', stdio({ args: ['-y', '@acme/mcp@latest'] })).avisos.join(), /versão não fixada/);
  assert.match(validarEntrada('a', stdio({ args: ['-y', '@acme/mcp'] })).avisos.join(), /versão não fixada/);
  assert.equal(validarEntrada('a', stdio()).avisos.length, 0);
});

test('resolver ${VAR}: resolve do .env/ambiente, aponta o que falta e não vaza o valor nas faltas', async () => {
  const { resolverEntrada, validarEntrada } = await reg();
  const { entrada } = validarEntrada('a', stdio({ args: ['-y', '@acme/mcp@1.2.3', '--org=${ORG}'] }));
  const r = resolverEntrada(entrada, { ACME_TOKEN: SEGREDO, ORG: 'minha' });
  assert.equal(r.cfg.env.ACME_TOKEN, SEGREDO);
  assert.ok(r.cfg.args.includes('--org=minha'));
  assert.deepEqual(r.faltando, []);
  assert.deepEqual(r.segredos.sort(), [SEGREDO, 'minha'].sort());
  const f = resolverEntrada(entrada, { ORG: 'x' });
  assert.deepEqual(f.faltando, ['ACME_TOKEN']);
  assert.ok(!JSON.stringify(f.faltando).includes('x'));
});

test('segredo: vai para o .env (0600), nunca para o mcp.json, nem para a listagem, o log ou o erro', async () => {
  const { criarRegistro } = await reg();
  const a = area();
  const r = criarRegistro({ area: a, env: {} });
  r.adicionar('acme', stdio());
  r.definirSegredo('ACME_TOKEN', SEGREDO);
  const env = fs.readFileSync(path.join(a, '.env'), 'utf8');
  assert.ok(env.includes('ACME_TOKEN'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(a, '.env')).mode & 0o777, 0o600);
  for (const arq of [path.join(a, 'mcp.json'), path.join(a, 'app', 'mcp-log.json')]) assert.ok(!fs.readFileSync(arq, 'utf8').includes(SEGREDO), arq);
  const pub = JSON.stringify(r.listar());
  assert.ok(!pub.includes(SEGREDO));
  assert.deepEqual(r.listar()[0].variaveisStatus, [{ nome: 'ACME_TOKEN', definida: true }]);
  assert.ok(!JSON.stringify(r.log()).includes(SEGREDO));
  assert.throws(() => r.definirSegredo('minuscula', 'x'), /nome de variável/);
  assert.throws(() => r.definirSegredo('A', 'x\ny'), /valor inválido/);
  // trocar e apagar preservam as outras linhas
  fs.appendFileSync(path.join(a, '.env'), 'OUTRA=1\n');
  r.definirSegredo('ACME_TOKEN', 'novo-valor-xyz');
  assert.match(fs.readFileSync(path.join(a, '.env'), 'utf8'), /OUTRA=1/);
  r.definirSegredo('ACME_TOKEN', null);
  assert.ok(!/ACME_TOKEN/.test(fs.readFileSync(path.join(a, '.env'), 'utf8')));
});

test('mascarar: troca valores conhecidos e padrões de token', async () => {
  const { mascarar } = await reg();
  assert.equal(mascarar(`erro com ${SEGREDO} aqui`, [SEGREDO]), 'erro com *** aqui');
  assert.ok(!mascarar('token ghp_' + 'b'.repeat(30)).includes('ghp_'));
});

test('pendente -> ligado só por ação explícita; adicionar sempre nasce desligado e pendente', async () => {
  const { criarRegistro } = await reg();
  const r = criarRegistro({ area: area(), env: {} });
  const { mcp } = r.adicionar('acme', { ...stdio(), ligado: true, escopo: { taylor: true } });
  assert.equal(mcp.ligado, false);
  assert.equal(mcp.pendente, true);
  assert.throws(() => r.ligar('acme'), /pendente de aprovação/);
  assert.throws(() => r.ligar('acme', { usuario: false, texto: 'x' }), /pendente de aprovação/);
  assert.throws(() => r.ligar('acme', { usuario: true }), /ok_texto/);
  assert.throws(() => r.atualizar('acme', { escopo: { taylor: true } }) && r.ligar('acme', {}), /pendente/);
  const l = r.ligar('acme', ok);
  assert.equal(l.mcp.ligado, true);
  assert.equal(l.mcp.pendente, false);
  assert.deepEqual(l.faltando, ['ACME_TOKEN']);
  // mudar o que executa invalida o ok
  const a = r.atualizar('acme', { args: ['-y', '@acme/mcp@9.9.9'] });
  assert.equal(a.mcp.pendente, true);
  assert.equal(a.mcp.ligado, false);
  // mudar só o escopo não
  r.ligar('acme', ok);
  assert.equal(r.atualizar('acme', { escopo: { agentes: ['qa'] } }).mcp.ligado, true);
  // log tem as ações, sem segredo
  assert.ok(r.log().some((x) => x.acao === 'aprovar+ligar'));
  r.desligar('acme');
  assert.equal(r.listar()[0].ligado, false);
  r.remover('acme');
  assert.deepEqual(r.listar(), []);
});

test('escopo: destino da sessão e tipos de agente', async () => {
  const { destinoDaSessao, entradaNoEscopo } = await ctx();
  assert.equal(destinoDaSessao({ principal: true }), 'taylor');
  assert.equal(destinoDaSessao({}), 'taylor');
  assert.equal(destinoDaSessao({ pai: 'p' }), 'agentes');
  assert.equal(destinoDaSessao({ jorel: true }), 'jorel');
  const e = (escopo) => ({ escopo });
  assert.equal(entradaNoEscopo(e({ taylor: true }), { principal: true }), true);
  assert.equal(entradaNoEscopo(e({ taylor: true }), { pai: 'p' }), false);
  assert.equal(entradaNoEscopo(e({ agentes: true }), { pai: 'p' }), true);
  assert.equal(entradaNoEscopo(e({ agentes: ['qa'] }), { pai: 'p', tipo: 'qa' }), true);
  assert.equal(entradaNoEscopo(e({ agentes: ['qa'] }), { pai: 'p', tipo: 'codigo' }), false);
  assert.equal(entradaNoEscopo(e({ agentes: ['qa'] }), { pai: 'p' }), false);
  assert.equal(entradaNoEscopo(e({ jorel: true }), { jorel: true }), true);
  assert.equal(entradaNoEscopo(e({ taylor: true, agentes: true }), { jorel: true }), false);
  assert.equal(entradaNoEscopo({}, { principal: true }), false);
});

test('montar mcpServers: só ligado, aprovado, no escopo e com variáveis; independe do nível de contexto', async () => {
  const { criarRegistro } = await reg();
  const { opcoesDeContexto } = await ctx();
  const a = area();
  const r = criarRegistro({ area: a, env: {} });
  r.adicionar('so-taylor', stdio({ escopo: { taylor: true } }));
  r.adicionar('so-qa', stdio({ escopo: { agentes: ['qa'] } }));
  r.adicionar('todos', stdio({ escopo: { taylor: true, agentes: true, jorel: true } }));
  r.adicionar('pendente', stdio({ escopo: { taylor: true } }));
  r.adicionar('sem-var', { tipo: 'http', url: 'https://x.com/mcp', headers: { Authorization: 'Bearer ${OUTRO_TOKEN}' }, escopo: { taylor: true } });
  for (const n of ['so-taylor', 'so-qa', 'todos', 'sem-var']) r.ligar(n, ok);
  r.definirSegredo('ACME_TOKEN', SEGREDO);
  const nomes = (meta) => Object.keys(r.montar(meta).servidores).sort();
  assert.deepEqual(nomes({ principal: true }), ['so-taylor', 'todos']);
  assert.deepEqual(nomes({ pai: 'p', tipo: 'qa' }), ['so-qa', 'todos']);
  assert.deepEqual(nomes({ pai: 'p', tipo: 'banco' }), ['todos']);
  assert.deepEqual(nomes({ jorel: true }), ['todos']);
  assert.deepEqual(r.montar({ principal: true }).ignorados, [{ nome: 'sem-var', motivo: 'faltam variáveis: OUTRO_TOKEN' }]);
  assert.equal(r.montar({ principal: true }).servidores['so-taylor'].env.ACME_TOKEN, SEGREDO); // vai para a sessão, nunca para API/log
  // o nível enxuto/mínimo corta os conectores do claude.ai, mas o registro entra do mesmo jeito (strict-mcp-config só ignora os de fora)
  for (const nivel of ['completo', 'enxuto', 'minimo']) assert.ok(opcoesDeContexto({ pai: 'p', tipo: 'qa' }, nivel).strictMcp === (nivel !== 'completo'));
  // sem arquivo: nada
  assert.deepEqual(criarRegistro({ area: area(), env: {} }).montar({ principal: true }).servidores, {});
});

test('ambiente do processo serve de reserva para ${VAR}; .env tem prioridade', async () => {
  const { criarRegistro } = await reg();
  const r = criarRegistro({ area: area(), env: { ACME_TOKEN: 'do-ambiente-1234' } });
  r.adicionar('acme', stdio({ escopo: { taylor: true } }));
  r.ligar('acme', ok);
  assert.equal(r.montar({ principal: true }).servidores.acme.env.ACME_TOKEN, 'do-ambiente-1234');
  r.definirSegredo('ACME_TOKEN', 'do-env-file-5678');
  assert.equal(r.montar({ principal: true }).servidores.acme.env.ACME_TOKEN, 'do-env-file-5678');
});

test('Testar: sobe o servidor stdio de teste, lista ferramentas e tokens; pendente não executa', async () => {
  const { criarRegistro } = await reg();
  const r = criarRegistro({ area: area(), env: {} });
  r.adicionar('local', { tipo: 'stdio', comando: process.execPath, args: [FIXTURE], escopo: { taylor: true } });
  await assert.rejects(() => r.testar('local'), /pendente/);
  r.ligar('local', ok);
  const t = await r.testar('local');
  assert.equal(t.ok, true);
  assert.equal(t.servidor, 'teste-mcp');
  assert.deepEqual(t.ferramentas.map((f) => f.nome), ['ola', 'soma']);
  assert.equal(t.ferramentas[0].descricao, 'Diz olá.');
  assert.ok(t.tokens > 20 && t.tokens < 500, `tokens ${t.tokens}`);
  assert.equal(r.listar()[0].ultimoTeste.ferramentas, 2);
  await assert.rejects(() => r.testar('nao-existe'), /não existe/);
});

test('Testar: erro do servidor volta mascarado, sem o valor do segredo', async () => {
  const { criarRegistro } = await reg();
  const a = area();
  const r = criarRegistro({ area: a, env: {} });
  r.adicionar('ruim', { tipo: 'stdio', comando: process.execPath, args: [FIXTURE], env: { MCP_TESTE_ERRO: '${MEU_SEGREDO}' } });
  r.ligar('ruim', ok);
  r.definirSegredo('MEU_SEGREDO', SEGREDO);
  const t = await r.testar('ruim');
  assert.equal(t.ok, false);
  assert.match(t.erro, /falhou com \*\*\*/);
  assert.ok(!JSON.stringify(t).includes(SEGREDO));
  assert.ok(!JSON.stringify(r.listar()).includes(SEGREDO));
  assert.ok(!fs.readFileSync(path.join(a, 'app', 'mcp-log.json'), 'utf8').includes(SEGREDO));
  // variável faltando: nem tenta executar
  r.adicionar('falta', { tipo: 'stdio', comando: process.execPath, args: [FIXTURE], env: { X: '${NAO_DEFINIDA}' } });
  r.ligar('falta', ok);
  assert.deepEqual((await r.testar('falta')).faltando, ['NAO_DEFINIDA']);
});

test('Testar: comando inexistente falha sem derrubar', async () => {
  const { criarRegistro } = await reg();
  const r = criarRegistro({ area: area(), env: {} });
  r.adicionar('nada', { tipo: 'stdio', comando: 'comando-que-nao-existe-xyz', args: [] });
  r.ligar('nada', ok);
  const t = await r.testar('nada', { limiteMs: 5000 });
  assert.equal(t.ok, false);
  assert.ok(t.erro);
});

test('estimarTokens cresce com as ferramentas', async () => {
  const { estimarTokens } = await reg();
  const um = estimarTokens([{ name: 'a', description: 'x', inputSchema: {} }]);
  const dois = estimarTokens([{ name: 'a', description: 'x', inputSchema: {} }, { name: 'b', description: 'y'.repeat(300), inputSchema: {} }]);
  assert.ok(dois > um * 2);
});

// ---- ferramentas da Taylor (dev-area-tela) -------------------------------------------------------------
async function ferramentas(meta = {}) {
  const { Sessoes } = await import(pathToFileURL(path.join(APP, 'sessoes.mjs')).href);
  const { ferramentasDeMcp, ferramentasDeVigia } = await import(pathToFileURL(path.join(APP, 'ferramentas-mcp.mjs')).href);
  const { criarRegistro } = await reg();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-tools-'));
  const registro = criarRegistro({ area: path.join(tmp, 'area'), env: {} });
  const g = new Sessoes({ dir: path.join(tmp, 's'), pluginDir: tmp, emitir: () => {}, mcpRegistro: registro });
  const sessao = await g.criar({ pasta: tmp });
  Object.assign(sessao.meta, meta);
  const ferr = Object.fromEntries(ferramentasDeMcp({ sessao }).map((t) => [t.name, t.handler]));
  return { ferr, registro, sessao, ferramentasDeVigia };
}
const txt = (r) => r.content.map((c) => c.text).join('\n');
const base = { nome: 'acme', fornecedor: 'Acme', fonte: 'https://acme.com/docs/mcp', comando: 'npx', args: ['-y', '@acme/mcp@1.2.3'], env: { ACME_TOKEN: '${ACME_TOKEN}' } };

test('Taylor: mcp_adicionar cria pendente e mcp_ligar recusa sem ok explícito', async () => {
  const { ferr, registro } = await ferramentas();
  const add = await ferr.mcp_adicionar(base, {});
  assert.ok(!add.isError, txt(add));
  assert.match(txt(add), /PENDENTE/);
  assert.match(txt(add), /npx -y @acme\/mcp@1\.2\.3/);
  assert.match(txt(add), /ACME_TOKEN \(FALTA\)/);
  assert.equal(registro.listar()[0].ligado, false);
  const semOk = await ferr.mcp_ligar({ nome: 'acme' }, {});
  assert.equal(semOk.isError, true);
  assert.match(txt(semOk), /ok explícito/);
  const semTexto = await ferr.mcp_ligar({ nome: 'acme', ok_do_usuario: true }, {});
  assert.equal(semTexto.isError, true);
  const lig = await ferr.mcp_ligar({ nome: 'acme', ok_do_usuario: true, ok_texto: 'pode ligar' }, {});
  assert.ok(!lig.isError, txt(lig));
  assert.match(txt(lig), /faltam variáveis \(ACME_TOKEN\)/);
  assert.ok(registro.log().some((l) => /pode ligar/.test(l.detalhe)));
});

test('Taylor: rascunho não grava; entrada com segredo literal ou comando vazio é recusada', async () => {
  const { ferr, registro } = await ferramentas();
  const r = await ferr.mcp_buscar_oficial(base, {});
  assert.match(txt(r), /nada foi gravado/);
  assert.deepEqual(registro.listar(), []);
  assert.equal((await ferr.mcp_adicionar({ ...base, env: { ACME_TOKEN: 'abc123' } }, {})).isError, true);
  assert.equal((await ferr.mcp_adicionar({ ...base, comando: '' }, {})).isError, true);
  assert.equal((await ferr.mcp_adicionar({ ...base, fonte: 'nao-e-link' }, {})).isError, true);
  assert.deepEqual(registro.listar(), []);
});

test('Taylor: testar pendente é recusado; lista e remove', async () => {
  const { ferr } = await ferramentas();
  await ferr.mcp_adicionar(base, {});
  assert.match(txt(await ferr.mcp_testar({ nome: 'acme' }, {})), /pendente/i);
  assert.match(txt(await ferr.mcp_listar({}, {})), /\[acme\] PENDENTE/);
  assert.match(txt(await ferr.mcp_remover({ nome: 'acme' }, {})), /Removido/);
  assert.match(txt(await ferr.mcp_listar({}, {})), /Nenhum MCP/);
});

test('só a conversa principal ganha as ferramentas mcp_* (agente e Jorel não)', async () => {
  const { ferramentasDeVigia, sessao } = await ferramentas();
  const permitidas = (s) => ferramentasDeVigia({ vigias: { todas: () => [] }, sessao: s }).permitidas;
  assert.ok(permitidas(sessao).includes('mcp__dev-area-tela__mcp_adicionar'));
  sessao.meta.pai = 'x';
  assert.ok(!permitidas(sessao).some((n) => /__mcp_/.test(n)));
  delete sessao.meta.pai; sessao.meta.jorel = true;
  assert.ok(!permitidas(sessao).some((n) => /__mcp_/.test(n)));
});

test('atualizar o escopo preserva o último teste (peso medido)', async () => {
  const { criarRegistro } = await reg();
  const r = criarRegistro({ area: area(), env: {} });
  r.adicionar('local', { tipo: 'stdio', comando: process.execPath, args: [FIXTURE] });
  r.ligar('local', ok);
  await r.testar('local');
  r.atualizar('local', { escopo: { taylor: true } });
  assert.equal(r.listar()[0].ultimoTeste.ferramentas, 2);
});
