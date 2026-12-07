// /api/sessoes/:id/responder/:arg e /api/sessoes/:id/voltar/:arg
import { comErros, json, lerJson } from '../../../../../../server/http';
import { nucleo } from '../../../../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const rotaNaoEncontrada = () => json({ erro: 'rota não encontrada' }, 404);

const tratar = comErros(async (req, ctx) => {
  const { id, acao, arg } = await ctx.params;
  if (!/^[a-f0-9]+$/.test(id) || !/^[a-z]+$/.test(acao)) return rotaNaoEncontrada();
  const s = nucleo().sessoes.pegar(id);
  if (!s) return json({ erro: 'sessão não encontrada' }, 404);
  if (acao === 'responder' && req.method === 'POST') {
    s.responder(decodeURIComponent(arg), await lerJson(req));
    return json({ ok: true });
  }
  if (acao === 'voltar' && req.method === 'POST') {
    const b = await lerJson(req);
    return json({ resultado: await s.voltar(decodeURIComponent(arg || ''), { simular: !!b.simular }) });
  }
  return rotaNaoEncontrada();
});

export const GET = tratar;
export const POST = tratar;
export const PUT = tratar;
export const PATCH = tratar;
export const DELETE = tratar;
