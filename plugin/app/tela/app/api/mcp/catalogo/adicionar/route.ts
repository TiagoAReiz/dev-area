// POST /api/mcp/catalogo/adicionar { id, nome? } — cria a entrada PENDENTE a partir do registro oficial (o servidor relê o item; nada de comando vem do navegador).
import { comErros, json, lerJson, soLocal } from '../../../../../server/http';
import { nucleo } from '../../../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = comErros(async (req) => {
  const negado = soLocal(req); if (negado) return negado;
  const c = await lerJson(req);
  // usuário clicando no painel = escolha consciente, inclusive de itens de comunidade (o cartão mostra o aviso e continua pendente)
  return json(await (nucleo() as any).mcpAdicionarDoCatalogo({ id: String(c.id || ''), nome: c.nome ? String(c.nome) : undefined, quem: 'painel', aceitarComunidade: true }));
});
