const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const MODELOS = path.join(__dirname, '..', 'plugin', 'templates');

test('nome do projeto: valida formato e conflitos', async () => {
  const { problemaNoNome } = await import('../plugin/app/criar-projeto.mjs');
  const wf = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-'));
  fs.mkdirSync(path.join(wf, 'existe'));
  assert.match(problemaNoNome('', { workfolder: wf }), /vazio/);
  assert.match(problemaNoNome('Meu App', { workfolder: wf }), /minúsculas/);
  assert.match(problemaNoNome('existe', { workfolder: wf }), /já existe/);
  assert.equal(problemaNoNome('meu-app-2', { workfolder: wf }), null);
});

test('cria projeto local: git com commit, CLAUDE.md, memória e índice', async () => {
  const { criarProjeto } = await import('../plugin/app/criar-projeto.mjs');
  const wf = fs.mkdtempSync(path.join(os.tmpdir(), 'wf-'));
  const dados = fs.mkdtempSync(path.join(os.tmpdir(), 'dados-'));
  fs.writeFileSync(path.join(dados, 'README.md'), '# Memória\n\n## Projetos\n<!-- dev-area:memoria adiciona linhas abaixo deste marcador -->\n- [velho](velho/README.md): x\n');
  const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
  g(dados, 'init', '-q', '-b', 'main'); g(dados, '-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.');
  g(dados, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  const passos = [];
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const antes = { ...process.env }; Object.assign(process.env, env);
  try {
    const r = await criarProjeto({ nome: 'app-teste', descricao: 'App de teste', visibilidade: 'local', workfolder: wf, dados, modelos: MODELOS, hoje: '2026-12-04', progresso: (t) => passos.push(t) });
    assert.equal(r.pasta, path.join(wf, 'app-teste'));
    assert.equal(r.repo, null);
    assert.equal(r.memoria, true);
    assert.match(g(r.pasta, 'log', '--oneline'), /Initial commit/);
    assert.match(fs.readFileSync(path.join(r.pasta, 'CLAUDE.md'), 'utf8'), /# app-teste[\s\S]*app-teste\//);
    for (const f of ['README.md', 'arquitetura.md', 'decisoes.md', 'estado-atual.md', 'roadmap.md']) assert.ok(fs.existsSync(path.join(dados, 'app-teste', f)), f);
    assert.doesNotMatch(fs.readFileSync(path.join(dados, 'app-teste', 'README.md'), 'utf8'), /\{\{/);
    assert.match(fs.readFileSync(path.join(dados, 'README.md'), 'utf8'), /marcador -->\n- \[app-teste\]\(app-teste\/README\.md\): App de teste\n- \[velho\]/);
    assert.match(g(dados, 'log', '--oneline', '-1'), /memory\(app-teste\): cria projeto/);
    assert.ok(passos.length >= 2);
    await assert.rejects(criarProjeto({ nome: 'app-teste', visibilidade: 'local', workfolder: wf, dados, modelos: MODELOS }), /já existe/);
  } finally { for (const k of Object.keys(env)) if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; }
});
