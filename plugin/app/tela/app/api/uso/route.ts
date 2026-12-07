import { comErros, json } from '../../../server/http';
import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const n = nucleo();
  const params = new URL(req.url).searchParams;
  return json({ uso: await n.sessoes.uso({ forcar: params.has('forcar') }) });
});
