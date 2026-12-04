// Várias contas por IA: pasta própria (login separado) com plugins/histórico compartilhados por junção.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('conta extra do Claude: compartilha plugins e histórico, login separado, remoção não apaga a principal', async () => {
  const principal = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-principal-'));
  fs.mkdirSync(path.join(principal, 'plugins'));
  fs.writeFileSync(path.join(principal, 'plugins', 'instalado.txt'), 'dev-area');
  fs.mkdirSync(path.join(principal, 'projects'));
  fs.writeFileSync(path.join(principal, 'settings.json'), '{"enabledPlugins":{}}');
  fs.writeFileSync(path.join(principal, '.credentials.json'), 'NAO-COMPARTILHAR');
  process.env.CLAUDE_CONFIG_DIR_PRINCIPAL = principal;
  const { Contas } = await import('../plugin/app/contas.mjs');
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'area-'));
  const c = new Contas({ arquivo: path.join(area, 'contas.json'), raiz: path.join(area, 'contas') });

  assert.throws(() => c.criar('gemini', 'x'), /Claude e Codex/);
  assert.throws(() => c.criar('claude', ''), /nome/);
  const t = c.criar('claude', 'Trabalho');
  assert.throws(() => c.criar('claude', 'trabalho'), /já existe/);

  // compartilhado: o plugin da principal aparece; o histórico escrito na extra aparece na principal
  assert.equal(fs.readFileSync(path.join(t.dir, 'plugins', 'instalado.txt'), 'utf8'), 'dev-area');
  fs.writeFileSync(path.join(t.dir, 'projects', 'sessao.jsonl'), 'x');
  assert.ok(fs.existsSync(path.join(principal, 'projects', 'sessao.jsonl')));
  assert.ok(fs.existsSync(path.join(t.dir, 'settings.json')), 'settings copiado');
  assert.ok(!fs.existsSync(path.join(t.dir, '.credentials.json')), 'login NÃO é compartilhado');

  assert.deepEqual(c.ambiente('claude', t.id), { CLAUDE_CONFIG_DIR: t.dir });
  assert.deepEqual(c.ambiente('claude', null), {});
  assert.equal(c.padrao('claude'), null);
  c.definirPadrao('claude', t.id);
  assert.equal(c.padrao('claude'), t.id);
  assert.deepEqual(c.publico().claude.map((x) => [x.nome, x.padrao]), [['Principal', false], ['Trabalho', true]]);

  c.remover('claude', t.id);
  assert.ok(!fs.existsSync(t.dir));
  assert.ok(fs.existsSync(path.join(principal, 'plugins', 'instalado.txt')), 'remover não apaga a principal');
  assert.ok(fs.existsSync(path.join(principal, 'projects', 'sessao.jsonl')));
  assert.equal(c.padrao('claude'), null);
  delete process.env.CLAUDE_CONFIG_DIR_PRINCIPAL;
});

test('sessão usa a conta escolhida (ou a padrão) e troca na hora', async () => {
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ses-'));
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const contas = { padrao: () => 'abc', pegar: (ia, id) => (id === 'abc' || id === 'def' ? { id, nome: id } : null), ambiente: (ia, id) => (id ? { CLAUDE_CONFIG_DIR: `/c/${id}` } : {}) };
  const g = new Sessoes({ dir, pluginDir: path.join(__dirname, '..', 'plugin'), emitir: () => {}, contas });
  const s = await g.criar({ pasta: proj });
  assert.equal(s.publica().conta, 'abc', 'sem escolha: a padrão');
  assert.deepEqual(s.ambienteDaConta('claude'), { CLAUDE_CONFIG_DIR: '/c/abc' });
  await s.configurar({ conta: 'def' });
  assert.equal(s.publica().conta, 'def');
  await s.configurar({ conta: '0' });
  assert.equal(s.publica().conta, null, '"0" = principal');
  await assert.rejects(s.configurar({ conta: 'zzz' }), /não encontrada/);
});
