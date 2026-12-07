// /api/vigias/:id/pausar, /retomar e /checar (porta de rotear() em plugin/app/server.mjs; qualquer método)
import { nucleo } from '../../../../../server/nucleo';
import { comErros, json } from '../../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const tratar = comErros(async (_req, ctx) => {
  const { id, acao } = await ctx.params;
  if (!/^[a-f0-9]+$/.test(id) || !/^[a-z]+$/.test(acao)) return json({ erro: 'rota não encontrada' }, 404);
  const { vigias } = nucleo();
  if (acao === 'pausar') { vigias.pausar(id, true); return json({ ok: true }); }
  if (acao === 'retomar') { vigias.pausar(id, false); return json({ ok: true }); }
  if (acao === 'checar') return json({ vigia: await vigias.checarAgora(id) });
  return json({ erro: 'rota não encontrada' }, 404);
});

export const GET = tratar;
export const POST = tratar;
export const PUT = tratar;
export const PATCH = tratar;
export const DELETE = tratar;
