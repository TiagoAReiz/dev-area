import { comErros, json, soLocal } from '@/server/http';
import { nucleo } from '@/server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const DELETE = comErros(async (req, ctx) => {
  const bloqueio = soLocal(req);
  if (bloqueio) return bloqueio;
  const { id } = await ctx.params;
  if (!/^[a-f0-9]+$/.test(id)) return json({ erro: 'rota não encontrada' }, 404);
  const n = nucleo();
  n.rede.revogar(id);
  n.emitir(null, { k: 'rede', rede: n.rede.publico() });
  return json({ ok: true });
});
