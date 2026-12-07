// GET, PATCH, DELETE /api/sessoes/:id
import { comErros, json, lerJson } from '../../../../server/http';
import { nucleo } from '../../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const rotaNaoEncontrada = () => json({ erro: 'rota não encontrada' }, 404);

const tratar = comErros(async (req, ctx) => {
  const { id } = await ctx.params;
  if (!/^[a-f0-9]+$/.test(id)) return rotaNaoEncontrada();
  const N = nucleo();
  const s = N.sessoes.pegar(id);
  if (!s) return json({ erro: 'sessão não encontrada' }, 404);
  if (req.method === 'GET') return json({ sessao: s.publica(), eventos: s.eventos(), pendentes: [...s.pendentes.keys()] });
  if (req.method === 'DELETE') {
    N.previews.parar(s.meta.id);
    s.apagar();
    return json({ ok: true });
  }
  if (req.method === 'PATCH') {
    await s.configurar(await lerJson(req));
    return json({ sessao: s.publica() });
  }
  return rotaNaoEncontrada();
});

export const GET = tratar;
export const POST = tratar;
export const PUT = tratar;
export const PATCH = tratar;
export const DELETE = tratar;
