// DELETE /api/contas/:ia/extra/:extra (ia: claude|codex; extra: id hex)
import { nucleo } from '../../../../../../server/nucleo';
import { json, soLocal, comErros } from '../../../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const DELETE = comErros(async (req, ctx) => {
  const { ia, extra } = await ctx.params;
  if (!/^(claude|codex)$/.test(ia) || !/^[a-f0-9]+$/.test(extra)) return json({ erro: 'rota não encontrada' }, 404);
  const negado = soLocal(req);
  if (negado) return negado;
  const n = nucleo() as any;
  n.contas.remover(ia, extra);
  n.emitir(null, { k: 'contas' });
  return json({ extras: n.contas.publico() });
});
