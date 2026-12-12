import { comErros, json, lerJson, soLocal } from '../../../../server/http';
import { nucleo } from '../../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// edita descrição, escopo, args, env, headers... (mudar o que executa volta a entrada para pendente)
export const PATCH = comErros(async (req, ctx) => {
  const negado = soLocal(req); if (negado) return negado;
  const { nome } = await ctx.params;
  return json((nucleo() as any).mcpRegistro.atualizar(nome, await lerJson(req), { quem: 'painel' }));
});

export const DELETE = comErros(async (req, ctx) => {
  const negado = soLocal(req); if (negado) return negado;
  const { nome } = await ctx.params;
  (nucleo() as any).mcpRegistro.remover(nome, { quem: 'painel' });
  return json({ ok: true });
});
