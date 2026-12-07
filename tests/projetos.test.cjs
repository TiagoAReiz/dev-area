const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('remote do GitHub vira dono/repo', async () => {
  const { repoDoRemote } = await import('../plugin/app/projetos.mjs');
  assert.equal(repoDoRemote('https://github.com/TiagoAReiz/dev-area.git'), 'TiagoAReiz/dev-area');
  assert.equal(repoDoRemote('git@github.com:o/r.js'), 'o/r.js');
  assert.equal(repoDoRemote('https://gitlab.com/o/r'), null);
});

test('lista junta local e GitHub e recusa repo inválido', async () => {
  const { Projetos } = await import('../plugin/app/projetos.mjs');
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const p = new Projetos({ pastasLocais: () => [pasta, pasta], workfolder: () => os.tmpdir() });
  p.cacheGh = { t: Date.now(), repos: [{ nameWithOwner: 'o/nuvem', description: 'd', isPrivate: true, pushedAt: '2026-01-01' }] };
  const { projetos } = await p.listar();
  assert.deepEqual(projetos.map((x) => [x.nome, x.local]), [[path.basename(pasta), true], ['nuvem', false]]);
  for (const ruim of ['../x', 'o/..', 'semdono', 'o/r;rm']) await assert.rejects(p.clonar(ruim), /repo inválido/);
});

test('pasta Documentos: registro do Windows (com variável), xdg no Linux e padrão ~/Documents', async () => {
  const { pastaDocumentos, workfolderPadrao } = await import('../plugin/app/projetos.mjs');
  const reg = () => '\r\nHKEY_CURRENT_USER\Software\Explorer\User Shell Folders\r\n    Personal    REG_EXPAND_SZ    %USERPROFILE%/OneDrive/Documentos\r\n';
  assert.equal(pastaDocumentos({ plataforma: 'win32', home: 'C:/Users/x', env: { UserProfile: 'C:/Users/x' }, rodar: reg }), 'C:/Users/x/OneDrive/Documentos');
  assert.equal(pastaDocumentos({ plataforma: 'win32', home: 'C:/Users/x', env: {}, rodar: reg }), path.join('C:/Users/x', 'Documents'));
  assert.equal(pastaDocumentos({ plataforma: 'linux', home: '/home/x', rodar: () => '/home/x/Documentos\n' }), '/home/x/Documentos');
  assert.equal(pastaDocumentos({ plataforma: 'linux', home: '/home/x', rodar: () => '/home/x\n' }), path.join('/home/x', 'Documents'));
  assert.equal(pastaDocumentos({ plataforma: 'darwin', home: '/Users/x', rodar: () => { throw new Error('x'); } }), path.join('/Users/x', 'Documents'));
  const antes = process.env.WORKFOLDER;
  try {
    process.env.WORKFOLDER = '/algum/lugar';
    assert.equal(workfolderPadrao(), '/algum/lugar');
    delete process.env.WORKFOLDER;
    assert.equal(path.basename(workfolderPadrao()), 'Projetos');
  } finally { if (antes === undefined) delete process.env.WORKFOLDER; else process.env.WORKFOLDER = antes; }
});
