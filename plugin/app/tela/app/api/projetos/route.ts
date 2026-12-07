// GET /api/projetos: lista de projetos (locais e do GitHub).
import { nucleo } from '../../../server/nucleo';
import { json, comErros } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const forcar = new URL(req.url).searchParams.has('forcar');
  return json(await nucleo().projetos.listar({ forcar }));
});
