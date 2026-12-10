import { comErros, json, lerJson } from '@/server/http';
import { nucleo } from '@/server/nucleo';
import { aparelhoDe } from './aparelho';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Chave pública VAPID + preferências + se este aparelho já está inscrito.
export const GET = comErros(async (req) => {
  const a = aparelhoDe(req);
  if ('erro' in a) return a.erro;
  const { push } = nucleo();
  return json({ chave: push.chavePublica(), ...push.estado(a.aparelho) });
});

// Preferências (valem para todos os aparelhos): { ativo?: boolean, turno?: boolean }
export const PATCH = comErros(async (req) => {
  const { push } = nucleo();
  return json({ prefs: push.mudarPrefs(await lerJson(req)) });
});
