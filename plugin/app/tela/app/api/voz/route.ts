// GET /api/voz: estado da voz e do ouvinte da Taylor no PC (ouvinte.ouvindo: o gatilho "Taylor" está de pé).
import { nucleo } from '../../../server/nucleo';
import { json, comErros } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async () => {
  const n = nucleo();
  return json({ ...n.voz.estado(), ouvinte: n.taylor?.estado?.() || null });
});
