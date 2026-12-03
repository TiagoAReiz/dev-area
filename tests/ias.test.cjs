const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('agente: argumentos', async () => {
  const { lerArgs } = await import('../plugin/scripts/agente.mjs');
  assert.match(lerArgs([]).erro, /--ia/);
  assert.match(lerArgs(['--ia', 'gpt']).erro, /codex ou gemini/);
  assert.match(lerArgs(['--ia']).erro, /exige um valor/);
  assert.match(lerArgs(['--ia', 'codex', '--xyz']).erro, /desconhecida/);
  const { opcoes } = lerArgs(['--ia', 'gemini', '--escrever', '--modelo', 'm', '--continuar', 's1', '--', 'faça x']);
  assert.deepEqual([opcoes.ia, opcoes.escrever, opcoes.modelo, opcoes.continuar, opcoes.prompt], ['gemini', true, 'm', 's1', 'faça x']);
});

test('skill delegar cobre o contrato do agente', () => {
  const skill = fs.readFileSync(path.join(__dirname, '..', 'plugin', 'skills', 'delegar', 'SKILL.md'), 'utf8');
  assert.match(skill, /^---\nname: delegar\n/);
  for (const t of ['--ia codex|gemini', '--escrever', '--continuar', 'indisponivel', 'não commite', 'Contas', 'segredo']) assert.ok(skill.includes(t), `falta: ${t}`);
});

test('sessão de outra IA: valida a IA e expõe no estado', async () => {
  const os = require('node:os');
  const { Sessoes } = await import('../plugin/app/sessoes.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const g = new Sessoes({ dir, pluginDir: path.join(__dirname, '..', 'plugin'), emitir: () => {} });
  await assert.rejects(g.criar({ pasta: proj, ia: 'gpt' }), /IA desconhecida/);
  const s = await g.criar({ pasta: proj, ia: 'codex' });
  assert.equal(s.publica().ia, 'codex');
  assert.equal(s.ehOutraIa(), true);
  assert.equal((await g.criar({ pasta: proj })).publica().ia, 'claude');
});

test('troca de IA na conversa: passa o resumo para a IA nova', async () => {
  const os = require('node:os');
  const { Sessoes, resumoParaPassagem } = await import('../plugin/app/sessoes.mjs');
  assert.equal(resumoParaPassagem([{ k: 'user', texto: 'oi' }, { k: 'texto', texto: 'olá' }, { k: 'delta', texto: 'x' }]), 'Usuário: oi\nResposta: olá');
  assert.match(resumoParaPassagem([{ k: 'texto', texto: 'a'.repeat(50) }], 20), /início omitido/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'proj-'));
  const g = new Sessoes({ dir, pluginDir: path.join(__dirname, '..', 'plugin'), emitir: () => {} });
  const s = await g.criar({ pasta: proj });
  s.registrar({ k: 'user', texto: 'cria o arquivo x' });
  s.registrar({ k: 'texto', texto: 'criei o x' });
  s.marcarVisto('claude');
  s.meta.status = 'trabalhando';
  await assert.rejects(s.configurar({ ia: 'codex' }), /espere/);
  s.meta.status = 'pronta';
  await s.configurar({ ia: 'codex' });
  assert.equal(s.publica().ia, 'codex');
  assert.match(s.notaPendente, /Passagem de bastão[\s\S]*Codex[\s\S]*Usuário: cria o arquivo x[\s\S]*Resposta: criei o x/);
  assert.equal(s.eventos().slice(-1)[0].k, 'ia');
  // volta para o Claude: só o que aconteceu depois da última vez dele
  s.notaPendente = null;
  s.registrar({ k: 'texto', texto: 'codex fez y' });
  s.marcarVisto('codex');
  await s.configurar({ ia: 'claude' });
  assert.match(s.notaPendente, /desde a sua última resposta[\s\S]*codex fez y/);
  assert.doesNotMatch(s.notaPendente, /cria o arquivo x/);
});
