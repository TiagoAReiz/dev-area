const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// a tela mostra (e o atualizador compara) a versão do app/package.json: tem que andar junto com a do plugin
test('versão do app é a mesma do plugin', () => {
  const ler = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'plugin', f), 'utf8'));
  const v = ler('.claude-plugin/plugin.json').version;
  assert.equal(ler('app/package.json').version, v);
  const lock = ler('app/package-lock.json');
  assert.equal(lock.version, v);
  assert.equal(lock.packages[''].version, v);
});
