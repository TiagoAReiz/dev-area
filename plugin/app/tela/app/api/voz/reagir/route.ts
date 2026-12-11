// POST /api/voz/reagir: { pedido, tipo: 'inicio'|'progresso', atividades?, contexto? } -> { texto } (frase curta que a
// Taylor fala enquanto o agente trabalha, escrita por um modelo rápido do Gemini). Sem Gemini ou sem cota: { texto: null }.
import { nucleo } from '../../../../server/nucleo';
import { json, lerJson } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = async (req: Request): Promise<Response> => {
  try {
    const { pedido, tipo, atividades, contexto } = (await lerJson(req)) || {};
    const texto: string | null = await nucleo().voz.reagir({
      pedido: typeof pedido === 'string' ? pedido : '',
      tipo: tipo === 'progresso' ? 'progresso' : 'inicio',
      atividades: Array.isArray(atividades) ? atividades.filter((a: unknown) => typeof a === 'string') : [],
      contexto: typeof contexto === 'string' ? contexto : '',
    });
    return json({ texto });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
};
