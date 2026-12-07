// POST /api/projetos/clonar
import { nucleo } from '../../../../server/nucleo';
import { json, lerJson } from '../../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = async (req: Request): Promise<Response> => {
  try {
    return json(await nucleo().projetos.clonar((await lerJson(req)).repo));
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
};
