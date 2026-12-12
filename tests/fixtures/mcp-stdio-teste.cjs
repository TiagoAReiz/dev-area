'use strict';
// Servidor MCP stdio mínimo para os testes do "Testar": initialize + tools/list, uma linha JSON por mensagem.
// Se MCP_TESTE_SEGREDO vier no ambiente, o erro de uma ferramenta inexistente o ecoa (para provar o mascaramento).
let buf = '';
process.stdin.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!l) continue;
    const m = JSON.parse(l);
    if (m.id == null) continue;
    let result;
    if (m.method === 'initialize') result = { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'teste-mcp', version: '0.0.1' } };
    else if (m.method === 'tools/list') result = { tools: [
      { name: 'ola', description: 'Diz olá.\nSegunda linha.', inputSchema: { type: 'object', properties: { quem: { type: 'string' } } } },
      { name: 'soma', description: 'Soma dois números.', inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } } } },
    ] };
    if (process.env.MCP_TESTE_ERRO) { process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -1, message: `falhou com ${process.env.MCP_TESTE_ERRO}` } })}\n`); continue; }
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: m.id, result })}\n`);
  }
});
