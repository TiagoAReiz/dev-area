// Painel /mcp: registro de MCPs do dev-area (~/.dev-area/mcp.json). Segredos nunca saem por aqui: só nome e "definida".
import { comErros, json, lerJson, soLocal } from '../../../server/http';
import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async () => {
  const n = nucleo() as any;
  return json({ servidores: n.mcpRegistro.listar(), conectores: n.conectoresMcp(), log: n.mcpRegistro.log().slice(-15).reverse(), arquivo: n.mcpRegistro.arqJson });
});

// adiciona uma entrada PENDENTE (o usuário aprova depois, vendo o comando exato)
export const POST = comErros(async (req) => {
  const negado = soLocal(req); if (negado) return negado;
  const n = nucleo() as any;
  const c = await lerJson(req);
  return json(n.mcpRegistro.adicionar(String(c.nome || ''), { ...c, origem: 'manual' }, { quem: 'painel' }));
});
