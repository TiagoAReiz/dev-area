import { query } from '@anthropic-ai/claude-agent-sdk';
import { estado } from '@/server/estado';
export const dynamic = 'force-dynamic';
// Uma sessão curta do SDK (haiku) rodando dentro do servidor do Next, com eventos indo pelo SSE.
export async function POST() {
  const q = query({ prompt: 'Responda exatamente: ok', options: { model: 'haiku', settingSources: [], maxTurns: 1, allowedTools: [] } });
  let texto = ''; let custo = 0;
  for await (const m of q) {
    estado.eventos.emit('ev', { k: 'sdk', tipo: m.type });
    if (m.type === 'result') { texto = (m as any).result; custo = (m as any).total_cost_usd; }
  }
  return Response.json({ texto, custo });
}
