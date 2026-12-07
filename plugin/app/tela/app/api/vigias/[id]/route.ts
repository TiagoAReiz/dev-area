// DELETE /api/vigias/:id (porta de rotear() em plugin/app/server.mjs)
import { nucleo } from '../../../../server/nucleo';
import { comErros, json } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const naoEncontrada = () => json({ erro: 'rota não encontrada' }, 404);

export const DELETE = comErros(async (_req, ctx) => {
  const { id } = await ctx.params;
  if (!/^[a-f0-9]+$/.test(id)) return naoEncontrada();
  nucleo().vigias.cancelar(id);
  return json({ ok: true });
});

const outro = async () => naoEncontrada();
export const GET = outro;
export const POST = outro;
export const PUT = outro;
export const PATCH = outro;
