// GET /api/mcp/catalogo?q=<termo>&fonte=registro|plugins — busca nos catálogos de MCP pelo servidor da tela (sem CORS, nada vaza para o navegador).
import { comErros, json } from '../../../../server/http';
import { nucleo } from '../../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const u = new URL(req.url);
  const q = (u.searchParams.get('q') || '').slice(0, 80);
  const fonte = u.searchParams.get('fonte') || 'registro';
  return json(await (nucleo() as any).mcpCatalogo.buscar({ q, fonte }));
});
