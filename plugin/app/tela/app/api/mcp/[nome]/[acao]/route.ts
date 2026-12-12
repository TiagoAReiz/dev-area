// POST /api/mcp/:nome/:acao  -> ligar | aprovar | desligar | testar | segredo
import { comErros, json, lerJson, soLocal } from '../../../../../server/http';
import { nucleo } from '../../../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = comErros(async (req, ctx) => {
  const negado = soLocal(req); if (negado) return negado;
  const { nome, acao } = await ctx.params;
  const reg = (nucleo() as any).mcpRegistro;
  const quem = { quem: 'painel' };
  switch (acao) {
    case 'aprovar': return json(reg.ligar(nome, { usuario: true, texto: 'botão Aprovar e ligar no painel' }, quem)); // clique do usuário no painel = ok explícito
    case 'ligar': return json(reg.ligar(nome, {}, quem)); // pendente recusa: só 'aprovar' libera
    case 'desligar': return json({ mcp: reg.desligar(nome, quem) });
    case 'testar': return json(await reg.testar(nome));
    case 'segredo': {
      const c = await lerJson(req);
      const e = reg.listar().find((x: any) => x.nome === nome);
      if (!e) return json({ erro: `MCP "${nome}" não existe` }, 400);
      if (!(e.variaveis || []).includes(String(c.variavel))) return json({ erro: 'essa variável não é usada por este MCP' }, 400);
      return json(reg.definirSegredo(String(c.variavel), c.valor, quem)); // devolve só { nome, definida }
    }
    default: return json({ erro: 'rota não encontrada' }, 404);
  }
});
