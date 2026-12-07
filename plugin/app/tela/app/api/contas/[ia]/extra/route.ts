// POST /api/contas/:ia/extra (ia: claude|codex): cria conta extra e abre o login.
import { nucleo } from '../../../../../server/nucleo';
import { json, soLocal, lerJson, comErros } from '../../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = comErros(async (req, ctx) => {
  const { ia } = await ctx.params;
  if (!/^(claude|codex)$/.test(ia)) return json({ erro: 'rota não encontrada' }, 404);
  const negado = soLocal(req);
  if (negado) return negado;
  const n = nucleo() as any;
  const b = await lerJson(req);
  const conta = n.contas.criar(ia, b.nome);
  n.abrirLogin(ia, n.contas.ambiente(ia, conta.id));
  n.emitir(null, { k: 'contas' });
  return json({ conta, extras: n.contas.publico() });
});
