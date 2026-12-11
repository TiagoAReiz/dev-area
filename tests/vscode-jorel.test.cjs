const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cfg = require('../vscode-jorel/lib/config');
const msg = require('../vscode-jorel/lib/mensagem');
const realce = require('../vscode-jorel/lib/realce');
const { relevante } = require('../vscode-jorel/lib/cliente');
const carregar = () => import('../plugin/app/tela/lib/trechos.ts');

test('config: URL padrão usa a porta do ambiente e o cookie devarea_<porta>', () => {
  assert.deepEqual(cfg.resolverUrl({}, {}), { base: 'http://127.0.0.1:4848', porta: 4848, cookie: 'devarea_4848' });
  assert.equal(cfg.resolverUrl({}, { DEV_AREA_PORTA: '5001' }).cookie, 'devarea_5001');
  assert.deepEqual(cfg.resolverUrl({ url: 'http://localhost:4900/' }, {}), { base: 'http://localhost:4900', porta: 4900, cookie: 'devarea_4900' });
});

test('config: recusa endereço que não seja local (o token não sai do computador)', () => {
  assert.throws(() => cfg.resolverUrl({ url: 'http://exemplo.com:4848' }, {}), /127\.0\.0\.1/);
  assert.throws(() => cfg.resolverUrl({ url: 'https://127.0.0.1:4848' }, {}), /http/);
  assert.throws(() => cfg.resolverUrl({ url: 'lixo' }, {}), /inválida/);
});

test('config: caminho do token respeita DEV_AREA_HOME, ~ e a configuração', () => {
  assert.equal(cfg.arquivoDoToken({}, { DEV_AREA_HOME: path.join('x', 'h') }, 'C'), path.join('x', 'h', 'app', 'token'));
  assert.equal(cfg.arquivoDoToken({}, {}, path.join('home', 'u')), path.join('home', 'u', '.dev-area', 'app', 'token'));
  assert.equal(cfg.arquivoDoToken({ tokenArquivo: '~/t' }, {}, 'H'), 'H/t');
});

test('config: lerToken lê, apara e avisa quando falta ou está vazio', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'jorel-tok-'));
  const f = path.join(d, 'token');
  fs.writeFileSync(f, ' abc123\n');
  assert.equal(cfg.lerToken(f), 'abc123');
  assert.equal(cfg.cabecalhoCookie({ cookie: 'devarea_4848' }, 'abc123'), 'devarea_4848=abc123');
  fs.writeFileSync(f, '\n');
  assert.throws(() => cfg.lerToken(f), /vazio/);
  assert.throws(() => cfg.lerToken(path.join(d, 'nao-existe')), /não encontrado/);
  fs.rmSync(d, { recursive: true, force: true });
});

test('mensagem: seleção vira pergunta com arquivo relativo, linhas e bloco de código', () => {
  const pasta = path.resolve('/proj');
  const m = msg.mensagemSelecao({ arquivo: path.join(pasta, 'src', 'a.ts'), linhaIni: 10, linhaFim: 12, texto: 'const a = 1;', linguagem: 'typescript', pergunta: 'isso vaza memória?', pastaJorel: pasta });
  assert.match(m, /^isso vaza memória\?/);
  assert.match(m, /src\/a\.ts, linhas 10-12/);
  assert.match(m, /```typescript src\/a\.ts:10\nconst a = 1;\n```$/);
});

test('mensagem: seleção grande é cortada no limite e avisa; cerca maior quando o código tem ```', () => {
  const m = msg.mensagemSelecao({ arquivo: path.resolve('/x/a.md'), linhaIni: 1, linhaFim: 1, texto: 'a'.repeat(1000), limite: 300 });
  assert.match(m, /cortada em 300 caracteres/);
  assert.ok(!m.includes('a'.repeat(301)));
  const c = msg.mensagemSelecao({ arquivo: path.resolve('/x/a.md'), linhaIni: 1, linhaFim: 1, texto: 'x\n```js\ny\n```' });
  assert.match(c, /\n````/);
});

test('mensagem: revisão manda só o caminho, sem o conteúdo do arquivo', () => {
  const m = msg.mensagemRevisao({ arquivo: path.resolve('/p/src/b.py'), pastaJorel: path.resolve('/p') });
  assert.match(m, /src\/b\.py/);
  assert.ok(m.length < 200);
});

test('localizarTrecho: acha o "antes" mesmo com CRLF e escolhe a ocorrência mais perto da linha', () => {
  const arq = ['a', 'x = 1', 'b', 'c', 'x = 1', 'd'].join('\r\n');
  assert.deepEqual(msg.localizarTrecho(arq, 'x = 1', 1), { ini: 1, fim: 1 });
  assert.deepEqual(msg.localizarTrecho(arq, 'x = 1', 5), { ini: 4, fim: 4 });
  assert.deepEqual(msg.localizarTrecho('a\nb\nc\nd', 'b\nc\n', 2), { ini: 1, fim: 2 });
  assert.equal(msg.localizarTrecho('a\nb', 'zzz', 1), null);
  assert.equal(msg.localizarTrecho('a\nb', '', 1), null);
});

test('resolverArquivo: fica dentro da pasta do Jorel', () => {
  const pasta = path.resolve('/proj');
  assert.equal(msg.resolverArquivo('src/a.ts', pasta), path.join(pasta, 'src', 'a.ts'));
  assert.equal(msg.resolverArquivo('../fora.ts', pasta), null);
  assert.equal(msg.resolverArquivo(path.resolve('/outro/a.ts'), pasta), null);
  assert.equal(msg.resolverArquivo(path.join(pasta, 'a.ts'), pasta), path.join(pasta, 'a.ts'));
});

test('cliente: só eventos da sessão do Jorel que mexem em trechos disparam atualização', () => {
  assert.equal(relevante({ sid: 'j1', ev: { k: 'trecho' } }, 'j1'), true);
  assert.equal(relevante({ sid: 'j1', ev: { k: 'delta' } }, 'j1'), false);
  assert.equal(relevante({ sid: 'outro', ev: { k: 'trecho' } }, 'j1'), false);
  assert.equal(relevante({ sid: 'x', ev: { k: 'meta' } }, null), true);
  assert.equal(relevante({}, null), false);
});

test('realce: prepararTrecho numera as linhas do arquivo novo e marca o diff', () => {
  const p = realce.prepararTrecho({ id: 'a', arquivo: 'src/a.ts', linha: 10, linguagem: 'ts', antes: 'let a = 1\nb', depois: 'const a = 1\nb', titulo: 'eu faria assim' });
  assert.equal(p.sugestao, true);
  assert.deepEqual(p.linhas.map((l) => [l.t, l.n]), [['-', ''], ['+', 10], [' ', 11]]);
  assert.match(p.linhas[1].html, /tk-k">const/);
  assert.equal(p.textoCopia, 'const a = 1\nb');
  const q = realce.prepararTrecho({ id: 'b', arquivo: 'a.py', linha: 3, linguagem: 'py', codigo: 'x = "<b>"  # oi' });
  assert.equal(q.sugestao, false);
  assert.match(q.linhas[0].html, /&lt;b&gt;/);
  assert.match(q.linhas[0].html, /tk-c">#/);
});

test('realce: diff e realce da extensão são iguais aos da tela (lib/trechos.ts)', async () => {
  const t = await carregar();
  const amostras = [['a\nb\nc', 'a\nB\nc'], ['', 'x'], ['x\ny', '']];
  for (const [a, b] of amostras) assert.deepEqual(realce.diffLinhas(a, b), t.diffLinhas(a, b));
  for (const l of ['const x = "a<b" // c', "def f(): return 1  # n", 'SELECT 1 -- x', '`t` + 3.5'])
    for (const lg of ['ts', 'py', 'sql']) assert.equal(realce.realcarLinha(l, lg), t.realcarLinha(l, lg));
});

test('package.json da extensão: contribui a view, os comandos e o menu do editor', () => {
  const p = require('../vscode-jorel/package.json');
  assert.equal(p.contributes.views.jorel[0].id, 'jorel.trechos');
  const cmds = p.contributes.commands.map((c) => c.command);
  for (const c of ['jorel.perguntarSelecao', 'jorel.revisarArquivo']) assert.ok(cmds.includes(c));
  assert.ok(p.contributes.menus['editor/context'].some((m) => m.command === 'jorel.perguntarSelecao'));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'vscode-jorel', p.main)));
});
