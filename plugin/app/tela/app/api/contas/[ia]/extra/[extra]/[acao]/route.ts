// POST /api/contas/:ia/extra/:extra/(login|padrao) (ia: claude|codex; extra: id hex, "0" = conta principal)
import { nucleo } from '../../../../../../../server/nucleo';
import { json, soLocal, comErros } from '../../../../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = comErros(async (req, ctx) => {
  const { ia, extra, acao } = await ctx.params;
  if (!/^(claude|codex)$/.test(ia) || !/^[a-f0-9]+$/.test(extra) || !/^(login|padrao)$/.test(acao)) {
    return json({ erro: 'rota não encontrada' }, 404);
  }
  const negado = soLocal(req);
  if (negado) return negado;
  const n = nucleo() as any;
  const alvo = extra === '0' ? null : extra; // "0" = conta principal
  if (acao === 'login') {
    n.abrirLogin(ia, n.contas.ambiente(ia, alvo));
    return json({ ok: true });
  }
  n.contas.definirPadrao(ia, alvo);
  n.emitir(null, { k: 'contas' });
  return json({ extras: n.contas.publico() });
});
