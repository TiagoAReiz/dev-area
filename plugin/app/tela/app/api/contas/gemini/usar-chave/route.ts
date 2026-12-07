// POST /api/contas/gemini/usar-chave
import { nucleo } from '../../../../../server/nucleo';
import { json, ehLocal, comErros } from '../../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = comErros(async (req) => {
  if (!ehLocal(req)) return json({ erro: 'só no computador' }, 403);
  const n = nucleo() as any;
  n.usarChaveNoGemini();
  return json({ contas: await n.estadoContas({ forcar: true }) });
});
