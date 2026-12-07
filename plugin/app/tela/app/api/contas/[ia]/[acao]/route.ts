// POST /api/contas/:ia/(login|instalar) (ia: codex|gemini)
import { nucleo } from '../../../../../server/nucleo';
import { json, ehLocal } from '../../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = async (req: Request, ctx: any): Promise<Response> => {
  const { ia, acao } = await ctx.params;
  if (!/^(codex|gemini)$/.test(ia) || !/^(login|instalar)$/.test(acao)) return json({ erro: 'rota não encontrada' }, 404);
  if (!ehLocal(req)) return json({ erro: 'só no computador' }, 403);
  const n = nucleo() as any;
  try {
    if (acao === 'login') {
      n.abrirLogin(ia);
      return json({ ok: true });
    }
    return json({ contas: await n.instalarIa(ia) });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
};
