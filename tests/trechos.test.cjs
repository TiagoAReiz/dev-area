const test = require('node:test');
const assert = require('node:assert/strict');
const carregar = () => import('../plugin/app/tela/lib/trechos.ts');

test('trechos: evento da ferramenta jorel_mostrar e blocos markdown com arquivo:linha', async () => {
  const { trechosDosEventos } = await carregar();
  const t = trechosDosEventos([
    { k: 'user', texto: 'oi' },
    { k: 'trecho', id: 'a1', arquivo: 'src/a.ts', linha: 12, antes: 'let a = 1', depois: 'const a = 1', titulo: 'eu faria assim' },
    { k: 'texto', texto: 'Olha:\n```ts src/b.ts:30\nconst b = 2;\n```\n e isto sem arquivo:\n```ts\nx\n```\n```diff src/c.py:5\n-old\n+new\n ctx\n```' },
  ]);
  assert.equal(t.length, 3);
  assert.deepEqual([t[0].arquivo, t[0].linha, t[0].linguagem, t[0].antes, t[0].depois, t[0].titulo], ['src/a.ts', 12, 'ts', 'let a = 1', 'const a = 1', 'eu faria assim']);
  assert.deepEqual([t[1].arquivo, t[1].linha, t[1].codigo, t[1].fonte], ['src/b.ts', 30, 'const b = 2;', 'texto']);
  assert.deepEqual([t[2].arquivo, t[2].linha, t[2].antes, t[2].depois, t[2].linguagem], ['src/c.py', 5, 'old\n ctx'.replace(' ctx', 'ctx'), 'new\nctx', 'py']);
});

test('diffLinhas: mantém o que não mudou e marca o que saiu e entrou', async () => {
  const { diffLinhas } = await carregar();
  assert.deepEqual(diffLinhas('a\nb\nc', 'a\nB\nc'), [{ t: ' ', s: 'a' }, { t: '-', s: 'b' }, { t: '+', s: 'B' }, { t: ' ', s: 'c' }]);
  assert.deepEqual(diffLinhas('x', 'x'), [{ t: ' ', s: 'x' }]);
  const grande = Array.from({ length: 500 }, (_, i) => String(i)).join('\n');
  assert.equal(diffLinhas(grande, `${grande}\nz`).filter((l) => l.t === '+').length, 501);
});

test('realce: escapa HTML e marca comentário, string, número e palavra-chave', async () => {
  const { realcarLinha, linguagemDe } = await carregar();
  const h = realcarLinha('const x = "<b>"; // 3', 'ts');
  assert.match(h, /<span class="tk-k">const<\/span>/);
  assert.match(h, /<span class="tk-s">&quot;|<span class="tk-s">"&lt;b&gt;"<\/span>/);
  assert.match(h, /<span class="tk-c">\/\/ 3<\/span>/);
  assert.doesNotMatch(h, /<b>/);
  assert.match(realcarLinha('x = 42  # nota', 'py'), /tk-n">42[\s\S]*tk-c"># nota/);
  assert.equal(linguagemDe('a/b.tsx'), 'ts');
  assert.equal(linguagemDe('a/b.py', 'diff'), 'py');
  assert.equal(realcarLinha('', 'ts'), '');
});
