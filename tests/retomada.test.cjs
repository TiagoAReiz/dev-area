'use strict';
// Ponto de retomada (hook PreCompact): monta o resumo certo a partir de um transcript sintético
// e o hook de início reinjeta depois de compactar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HOOKS = path.join(__dirname, '..', 'plugin', 'hooks');
const linha = (o) => JSON.stringify(o);
const user = (texto, extra = {}) => linha({ type: 'user', isSidechain: false, message: { role: 'user', content: texto }, ...extra });
const assistente = (content) => linha({ type: 'assistant', isSidechain: false, message: { role: 'assistant', content } });
const resultado = (id, texto) => linha({ type: 'user', isSidechain: false, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: texto }] } });

function transcript(dir) {
  const linhas = [
    user('pedido antigo que já foi resumido'),
    assistente([{ type: 'tool_use', id: 't0', name: 'Edit', input: { file_path: '/repo/antigo.js' } }]),
    linha({ type: 'system', subtype: 'compact_boundary' }),
    user('Implementa o login com Google e roda os testes'),
    assistente([{ type: 'tool_use', id: 't1', name: 'TodoWrite', input: { todos: [
      { content: 'criar rota /auth/google', status: 'completed' }, { content: 'escrever testes', status: 'in_progress' }, { content: 'abrir PR', status: 'pending' }] } }]),
    assistente([{ type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: '/repo/src/auth.ts' } }]),
    assistente([{ type: 'tool_use', id: 't3', name: 'Write', input: { file_path: '/repo/src/auth.test.ts' } }]),
    assistente([{ type: 'tool_use', id: 't4', name: 'Agent', input: { subagent_type: 'dev-area:revisor', description: 'revisar auth', run_in_background: true } }]),
    assistente([{ type: 'tool_use', id: 't5', name: 'Agent', input: { subagent_type: 'general-purpose', description: 'pesquisar oauth', run_in_background: true } }]),
    user('<task-notification>\n<task-id>x1</task-id>\n<tool-use-id>t5</tool-use-id>\n<status>completed</status></task-notification>'),
    assistente([{ type: 'tool_use', id: 't6', name: 'Bash', input: { command: 'npm test', description: 'Roda os testes', run_in_background: true } }]),
    resultado('t6', 'Command running in background with ID: bash9'),
    assistente([{ type: 'tool_use', id: 't7', name: 'TaskStop', input: { task_id: 'bash9' } }]),
    assistente([{ type: 'text', text: 'Rota criada; agora escrevendo os testes do callback.' }]),
    linha({ type: 'user', isSidechain: true, message: { role: 'user', content: 'mensagem de subagente: não é pedido do usuário' } }),
  ];
  const arq = path.join(dir, 't.jsonl');
  fs.writeFileSync(arq, linhas.join('\n'));
  return arq;
}

test('monta o ponto de retomada a partir do trecho desde a última compactação', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ret-'));
  const area = path.join(dir, 'area');
  const entrada = JSON.stringify({ session_id: 'abc', transcript_path: transcript(dir), cwd: dir, trigger: 'auto' });
  const r = spawnSync(process.execPath, [path.join(HOOKS, 'retomada.mjs'), 'salvar'], { input: entrada, env: { ...process.env, DEV_AREA_HOME: area }, encoding: 'utf8' });
  assert.equal(r.status, 0);
  const md = fs.readFileSync(path.join(area, 'retomada', 'abc.md'), 'utf8');
  assert.match(md, /Implementa o login com Google/);
  assert.doesNotMatch(md, /pedido antigo|antigo\.js/, 'o que veio antes da última compactação fica de fora');
  assert.doesNotMatch(md, /mensagem de subagente/);
  assert.match(md, /\[x\] criar rota/); assert.match(md, /\[>\] escrever testes/); assert.match(md, /\[ \] abrir PR/);
  assert.match(md, /src\/auth\.ts \(editado\)/); assert.match(md, /auth\.test\.ts \(criado\/reescrito\)/);
  assert.match(md, /agente revisor: revisar auth/, 'agente em 2º plano sem aviso de fim aparece');
  assert.doesNotMatch(md, /pesquisar oauth/, 'agente que já avisou que terminou some');
  assert.doesNotMatch(md, /comando: Roda os testes/, 'comando parado com TaskStop some');
  assert.match(md, /Rota criada; agora escrevendo/);
  assert.match(md, /Continue exatamente de onde parou/);
});

test('entrada inválida não quebra (hook nunca trava o Claude)', () => {
  const r = spawnSync(process.execPath, [path.join(HOOKS, 'retomada.mjs'), 'salvar'], { input: 'lixo', encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, '');
});
