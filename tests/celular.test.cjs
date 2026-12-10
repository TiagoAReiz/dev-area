const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const carregar = () => import('../plugin/app/tela/lib/celular.ts');

test('escolherPrincipal: a marcada vence a de agentes mais recente', async () => {
  const { escolherPrincipal } = await carregar();
  const sessoes = {
    a: { id: 'a', atualizada: 1, principal: true },
    b: { id: 'b', atualizada: 5 },
    f: { id: 'f', atualizada: 9, pai: 'b' },
    c: { id: 'c', atualizada: 7 },
  };
  assert.equal(escolherPrincipal(sessoes), 'a');
});

test('escolherPrincipal: sem marcada, a de agentes mais recente; sem agentes, a mais recente', async () => {
  const { escolherPrincipal } = await carregar();
  assert.equal(escolherPrincipal({ b: { id: 'b', atualizada: 5 }, f: { id: 'f', atualizada: 9, pai: 'b' }, c: { id: 'c', atualizada: 7 } }), 'b');
  assert.equal(escolherPrincipal({ b: { id: 'b', atualizada: 5 }, c: { id: 'c', atualizada: 7 } }), 'c');
  assert.equal(escolherPrincipal({}), undefined);
});

test('escolherPrincipal: marcada arquivada ou que é agente não conta', async () => {
  const { escolherPrincipal } = await carregar();
  const sessoes = {
    a: { id: 'a', atualizada: 9, principal: true, arquivada: true },
    p: { id: 'p', atualizada: 2 },
    f: { id: 'f', atualizada: 8, pai: 'p', principal: true },
    c: { id: 'c', atualizada: 7 },
  };
  assert.equal(escolherPrincipal(sessoes), 'p');
});

test('deveAbrirTaylor: celular na raiz vai para o /taylor; PC local não', async () => {
  const { deveAbrirTaylor, ehAcessoCelular } = await carregar();
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';
  const pc = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36';
  assert.equal(deveAbrirTaylor({ caminho: '/', host: 'notebook-tiago.tail94fe99.ts.net', userAgent: iphone }), true);
  assert.equal(deveAbrirTaylor({ caminho: '/', host: '192.168.0.10', userAgent: pc }), true, 'IP da rede = aparelho pareado');
  assert.equal(deveAbrirTaylor({ caminho: '/', host: '127.0.0.1', userAgent: iphone }), true, 'user-agent de celular');
  for (const host of ['127.0.0.1', 'localhost', '[::1]', '::1']) assert.equal(deveAbrirTaylor({ caminho: '/', host, userAgent: pc }), false, host);
  assert.equal(ehAcessoCelular({ host: '', userAgent: '' }), false);
});

test('deveAbrirTaylor: "ver tudo", ?nova=1 e outras rotas ficam onde estão', async () => {
  const { deveAbrirTaylor } = await carregar();
  const base = { host: 'notebook.tail.ts.net', userAgent: 'iPhone Mobile' };
  assert.equal(deveAbrirTaylor({ ...base, caminho: '/', verTudo: true }), false);
  assert.equal(deveAbrirTaylor({ ...base, caminho: '/', nova: true }), false);
  assert.equal(deveAbrirTaylor({ ...base, caminho: '/conversa/x' }), false);
  assert.equal(deveAbrirTaylor({ ...base, caminho: '/taylor' }), false);
});

test('Sessoes: só uma principal; garantirPrincipal marca só se não houver', async () => {
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devarea-principal-'));
  const emitidos = [];
  const g = new Sessoes({ dir, pluginDir: path.join(__dirname, '..', 'plugin'), emitir: (sid, ev) => emitidos.push([sid, ev]) });
  const a = await g.criar({ pasta: dir, titulo: 'a' });
  const b = await g.criar({ pasta: dir, titulo: 'b' });
  const antes = a.meta.atualizada;
  g.garantirPrincipal(a.meta.id);
  assert.equal(a.publica().principal, true);
  g.garantirPrincipal(b.meta.id);
  assert.equal(b.publica().principal, false, 'já havia uma principal');
  await b.configurar({ principal: true });
  assert.equal(a.publica().principal, false);
  assert.equal(b.publica().principal, true);
  assert.equal(a.meta.atualizada, antes, 'marcar não reordena a lateral');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, `${b.meta.id}.json`), 'utf8')).principal, true);
  await b.configurar({ principal: false });
  assert.equal(b.publica().principal, false);
  g.garantirPrincipal(a.meta.id);
  assert.equal(a.publica().principal, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('normalizarTema: só clássico e Taylor; quem tinha jarvis vira taylor e neon cai no clássico', async () => {
  const { normalizarTema, TEMAS } = await import('../plugin/app/tela/lib/tema.ts');
  assert.deepEqual(TEMAS.map(([t]) => t), ['classico', 'taylor']);
  assert.equal(normalizarTema('taylor'), 'taylor');
  assert.equal(normalizarTema('jarvis'), 'taylor');
  assert.equal(normalizarTema('neon'), 'classico');
  assert.equal(normalizarTema('classico'), 'classico');
  assert.equal(normalizarTema(null), 'classico');
  assert.equal(normalizarTema('qualquer'), 'classico');
});

test('PWA da Taylor: manifest, service worker e ícones públicos; /jarvis redireciona', () => {
  const app = path.join(__dirname, '..', 'plugin', 'app');
  const manifest = fs.readFileSync(path.join(app, 'tela', 'app', 'manifest.ts'), 'utf8');
  assert.match(manifest, /name: 'Taylor'/);
  assert.match(manifest, /start_url: '\/taylor'/);
  for (const f of ['taylor-192.png', 'taylor-512.png', 'apple-touch-icon.png', 'taylor.svg']) assert.ok(fs.existsSync(path.join(app, 'tela', 'public', f)), f);
  const server = fs.readFileSync(path.join(app, 'server.mjs'), 'utf8');
  for (const f of ['/taylor-192.png', '/taylor-512.png', '/taylor.svg', '/sw.js', '/manifest.webmanifest']) assert.ok(server.includes(`'${f}'`), `${f} em PWA_PUBLICOS`);
  assert.match(server, /'\/jarvis-192\.png': '\/taylor-192\.png'/, 'ícone antigo redireciona');
  const sw = fs.readFileSync(path.join(app, 'tela', 'public', 'sw.js'), 'utf8');
  assert.doesNotMatch(sw, /jarvis/i);
  const config = fs.readFileSync(path.join(app, 'tela', 'next.config.mjs'), 'utf8');
  assert.match(config, /source: '\/jarvis', destination: '\/taylor'/);
  assert.match(config, /source: '\/jarvis\/ajuda', destination: '\/taylor\/ajuda'/);
});
