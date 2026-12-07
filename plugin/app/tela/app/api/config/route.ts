import { comErros, json, lerJson } from '../../../server/http';
import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async () => json({ config: nucleo().sessoes.config() }));

export const PATCH = comErros(async (req) => {
  const n = nucleo();
  const c = n.sessoes.salvarConfig(await lerJson(req));
  n.emitir(null, { k: 'config', config: c });
  return json({ config: c });
});
