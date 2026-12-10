const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const mod = () => import(pathToFileURL(path.join(__dirname, '..', 'plugin', 'app', 'conversas-pc.mjs')).href);
const jl = (...l) => l.map((x) => JSON.stringify(x)).join('\n') + '\n';
const user = (text, extra = {}) => ({ type: 'user', cwd: 'C:\\proj\\a', message: { role: 'user', content: text }, ...extra });

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conv-pc-'));
  const p1 = path.join(dir, 'proj-a');
  const p2 = path.join(dir, 'proj-b');
  fs.mkdirSync(path.join(p1, 'sid-3', 'subagents'), { recursive: true });
  fs.mkdirSync(p2, { recursive: true });
  const f1 = path.join(p1, 'sid-1.jsonl');
  const f2 = path.join(p1, 'sid-2.jsonl');
  const f3 = path.join(p2, 'sid-3.jsonl');
  fs.writeFileSync(f1, jl(
    { type: 'ai-title', aiTitle: 'Título antigo' }, { type: 'ai-title', aiTitle: 'Ação de migração' },
    user('primeiro pedido'), { type: 'last-prompt', lastPrompt: 'faça o deploy' }));
  fs.writeFileSync(f2, jl(user('<command>x</command>'), user('Quero um relatório bonito'), user('outro pedido final')) + 'lixo{\n');
  fs.writeFileSync(f3, jl({ type: 'ai-title', aiTitle: 'Recente' }, { ...user('oi'), cwd: 'C:\\proj\\b' }));
  fs.writeFileSync(path.join(p1, 'sid-3', 'subagents', 'x.jsonl'), jl(user('sub')));
  const agora = Date.now() / 1000;
  fs.utimesSync(f1, agora - 7200, agora - 7200);
  fs.utimesSync(f2, agora - 3600, agora - 3600);
  fs.utimesSync(f3, agora - 5, agora - 5);
  return dir;
}

test('listarConversasPc lista só os jsonl de 1º nível, por mtime', async () => {
  const { listarConversasPc } = await mod();
  const l = listarConversasPc({ dir: fixture() });
  assert.deepStrictEqual(l.map((c) => c.sid), ['sid-3', 'sid-2', 'sid-1']);
  assert.strictEqual(l[0].titulo, 'Recente');
  assert.strictEqual(l[0].pasta, 'C:\\proj\\b');
  assert.strictEqual(l[0].ativa, true);
  assert.strictEqual(l[1].titulo, 'Quero um relatório bonito');
  assert.strictEqual(l[1].ultimoPedido, 'outro pedido final');
  assert.strictEqual(l[1].ativa, false);
  assert.strictEqual(l[2].titulo, 'Ação de migração');
  assert.strictEqual(l[2].ultimoPedido, 'faça o deploy');
  assert.strictEqual(l[2].pasta, 'C:\\proj\\a');
});

test('busca ignora acento e maiúscula', async () => {
  const { listarConversasPc } = await mod();
  const dir = fixture();
  assert.deepStrictEqual(listarConversasPc({ dir, busca: 'ACAO' }).map((c) => c.sid), ['sid-1']);
  assert.deepStrictEqual(listarConversasPc({ dir, busca: 'relatorio' }).map((c) => c.sid), ['sid-2']);
  assert.deepStrictEqual(listarConversasPc({ dir, busca: 'PROJ\\B' }).map((c) => c.sid), ['sid-3']);
  assert.deepStrictEqual(listarConversasPc({ dir, busca: 'DEPLOY' }).map((c) => c.sid), ['sid-1']);
});

test('acharConversaPc', async () => {
  const { acharConversaPc } = await mod();
  const dir = fixture();
  const c = acharConversaPc('sid-2', { dir });
  assert.strictEqual(c.sid, 'sid-2');
  assert.ok(c.arquivo.endsWith('sid-2.jsonl'));
  assert.strictEqual(acharConversaPc('nao-existe', { dir }), null);
});

test('lerConversaPc filtra ruído e corta mantendo o fim', async () => {
  const { lerConversaPc } = await mod();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conv-pc-'));
  fs.mkdirSync(path.join(dir, 'p'));
  fs.writeFileSync(path.join(dir, 'p', 's.jsonl'), jl(
    user('pedido bom'),
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'RESULTADO' }] } },
    user('META', { isMeta: true }),
    user('SIDE', { isSidechain: true }),
    user('<tag>ruido</tag>'),
    { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'PENSANDO' }, { type: 'text', text: 'resposta boa' }, { type: 'tool_use', name: 'Bash', input: {} }] } },
  ));
  const t = lerConversaPc('s', { dir });
  assert.strictEqual(t, 'Usuário: pedido bom\nResposta: resposta boa');
  const c = lerConversaPc('s', { dir, max: 10 });
  assert.ok(c.startsWith('(…início omitido…)\n'));
  assert.ok(c.endsWith('sposta boa'));
  assert.strictEqual(lerConversaPc('x', { dir }), '');
});
