const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const carregar = () => import('../plugin/app/orquestrador.mjs');

function pastaDados(quadro) {
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'quadro-taylor-'));
  if (quadro !== undefined) {
    fs.mkdirSync(path.join(dados, 'taylor'));
    fs.writeFileSync(path.join(dados, 'taylor', 'quadro.md'), quadro);
  }
  return dados;
}

const AGENTES = [
  { id: 'a1', titulo: '🤖 Tela nova', status: 'trabalhando', modelo: 'sonnet', worktree: { branch: 'dev-area/tela-1' } },
  { id: 'b2', titulo: '🤖 Voz', status: 'pronta', modelo: 'opus', agente: { relatorio: 'Feito: voz.\nResultado: testes verdes\n' + 'x'.repeat(500) } },
];

test('contextoPosCompactacao: com quadro e agentes', async () => {
  const { contextoPosCompactacao } = await carregar();
  const dados = pastaDados('# Quadro\n## Em andamento\n- tela nova\n');
  const ctx = contextoPosCompactacao({ principal: true, filhos: AGENTES, dados });
  assert.match(ctx, /acabou de ser compactada/);
  assert.match(ctx, /## Em andamento\n- tela nova/);
  assert.ok(ctx.includes(path.join(dados, 'taylor', 'quadro.md')));
  assert.match(ctx, /\[a1\] 🤖 Tela nova · rodando · sonnet · dev-area\/tela-1/);
  assert.match(ctx, /\[b2\] 🤖 Voz · pronto · opus · sem worktree · Feito: voz\. Resultado: testes verdes/);
  // relatório em uma linha só e curto
  const linhaB2 = ctx.split('\n').find((l) => l.includes('[b2]'));
  assert.ok(linhaB2.length < 260, linhaB2.length);
  assert.ok(linhaB2.endsWith('…'));
});

test('contextoPosCompactacao: sem quadro, só os agentes; sem nada, vazio', async () => {
  const { contextoPosCompactacao } = await carregar();
  const dados = pastaDados();
  const so = contextoPosCompactacao({ principal: true, filhos: AGENTES, dados });
  assert.doesNotMatch(so, /Seu quadro/);
  assert.match(so, /\[a1\]/);
  assert.strictEqual(contextoPosCompactacao({ principal: true, filhos: [], dados }), '');
  // quadro vazio (só espaços) conta como sem quadro
  assert.strictEqual(contextoPosCompactacao({ principal: true, filhos: [], dados: pastaDados('  \n\n') }), '');
  // pasta de dados inexistente não lança
  assert.strictEqual(contextoPosCompactacao({ principal: true, dados: path.join(dados, 'nao', 'existe') }), '');
});

test('contextoPosCompactacao: trunca o quadro no limite', async () => {
  const { contextoPosCompactacao, LIMITE_QUADRO } = await carregar();
  assert.strictEqual(LIMITE_QUADRO, 6000);
  const dados = pastaDados(`INICIO${'a'.repeat(10000)}FIM`);
  const ctx = contextoPosCompactacao({ principal: true, dados });
  assert.match(ctx, /INICIO/);
  assert.doesNotMatch(ctx, /FIM/);
  assert.match(ctx, /cortado em 6000 caracteres/);
  assert.ok(ctx.length < 6000 + 600, ctx.length);
  const curto = contextoPosCompactacao({ principal: true, dados, limite: 100 });
  assert.match(curto, /cortado em 100 caracteres/);
  assert.ok(curto.length < 100 + 600);
});

test('contextoPosCompactacao: só na conversa principal', async () => {
  const { contextoPosCompactacao } = await carregar();
  const dados = pastaDados('# Quadro\n- algo');
  assert.strictEqual(contextoPosCompactacao({ principal: false, filhos: AGENTES, dados }), '');
  assert.strictEqual(contextoPosCompactacao({ filhos: AGENTES, dados }), '');
});

test('agente_listar e o contexto usam a mesma linha do agente', async () => {
  const { linhaDoAgente } = await carregar();
  assert.strictEqual(linhaDoAgente(AGENTES[0]), '- [a1] 🤖 Tela nova · rodando · sonnet · dev-area/tela-1');
  assert.match(linhaDoAgente({ id: 'c', titulo: 't', status: 'esquisito' }), /· esquisito · - · sem worktree$/);
});

test('instruções do orquestrador mandam manter o quadro', async () => {
  const { instrucoesDoOrquestrador } = await carregar();
  assert.match(instrucoesDoOrquestrador(), /\$DEV_AREA_DADOS\/taylor\/quadro\.md/);
});

test('sessoes.mjs: hook SessionStart (compact) só reinjeta na principal', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'app', 'sessoes.mjs'), 'utf8');
  assert.match(src, /SessionStart: \[\{\s*matcher: 'compact'/);
  assert.match(src, /additionalContext: ctx/);
  assert.match(src, /const principal = !!this\.meta\.principal && !this\.meta\.pai;/);
});
