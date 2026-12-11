// Mede o contexto fixo de uma sessão do Claude (o `usage` do primeiro turno de "oi") com variações de opções do SDK.
// Uso: node scripts/medir-contexto.mjs [variacao ...]   (sem argumentos roda todas). Gasta poucos tokens (haiku, 1 turno).
import { query, createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

// servidor MCP em processo parecido com o dev-area-tela (uma ferramenta)
const tela = () => ({ 'dev-area-tela': createSdkMcpServer({ name: 'dev-area-tela', tools: [tool('ping', 'ping', { a: z.string() }, async () => ({ content: [{ type: 'text', text: 'pong' }] }))] }) });
const SET = JSON.stringify({ autoCompactWindow: 100_000_000, enableWorkflows: true });

const VARIACOES = {
  atual: {}, // o que a tela faz hoje: settingSources user/project/local + conectores da conta
  'sem-conectores': { extraArgs: { 'strict-mcp-config': null } },
  'sem-skills': { settingSources: ['project', 'local'], extraArgs: { 'strict-mcp-config': null } },
  'sem-nada': { settingSources: [], extraArgs: { 'strict-mcp-config': null } },
  // o que um agente da tela recebe hoje / com as opções enxutas
  'agente-atual': { mcpServers: tela(), extraArgs: { chrome: null, settings: SET } },
  'agente-enxuto': { mcpServers: tela(), extraArgs: { 'strict-mcp-config': null, settings: SET } },
  'agente-enxuto-chrome': { mcpServers: tela(), extraArgs: { 'strict-mcp-config': null, chrome: null, settings: SET } },
  'agente-minimo': { settingSources: ['project', 'local'], mcpServers: tela(), extraArgs: { 'strict-mcp-config': null, 'disable-slash-commands': null, settings: SET } },
  'agente-enxuto-sem-skills': { mcpServers: tela(), extraArgs: { 'strict-mcp-config': null, 'disable-slash-commands': null, settings: SET } },
};

async function medir(nome, extra) {
  const opcoes = { cwd: process.env.MEDIR_PASTA || process.cwd(), model: 'haiku', permissionMode: 'bypassPermissions', allowDangerouslySkipPermissions: true,
    settingSources: ['user', 'project', 'local'], maxTurns: 1, systemPrompt: { type: 'preset', preset: 'claude_code' }, ...extra };
  const q = query({ prompt: 'responda só: ok', options: opcoes });
  let init = null; let fim = null; let ctx = null;
  for await (const m of q) {
    if (m.type === 'system' && m.subtype === 'init') { init = m; try { ctx = await q.getContextUsage({ detail: 'summary' }); } catch { /* */ } }
    if (m.type === 'result') fim = m;
  }
  const u = fim?.usage || {};
  return { nome, ferramentas: init?.tools?.length, mcp: (init?.mcp_servers || []).map((x) => `${x.name}:${x.status}`).filter((x) => !/claude\.ai|plugin:/.test(x)).join(','), mcpTotal: (init?.mcp_servers || []).length, chromeTools: (init?.tools || []).filter((x) => /chrome/i.test(x)).length, telaTools: (init?.tools || []).filter((x) => /dev-area-tela/.test(x)).length, skills: init?.skills?.length, entrada: u.input_tokens, cacheEscrito: u.cache_creation_input_tokens, cacheLido: u.cache_read_input_tokens, saida: u.output_tokens,
    contexto: ctx?.totalTokens, categorias: (ctx?.categories || []).filter((c) => c.kind === 'used' && c.tokens > 0).map((c) => `${c.name}:${c.tokens}`).join(' | ') };
}

const quais = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VARIACOES);
for (const v of quais) {
  try { console.log(JSON.stringify(await medir(v, VARIACOES[v] || {}))); } catch (e) { console.log(JSON.stringify({ nome: v, erro: String(e.message).slice(0, 200) })); }
}
