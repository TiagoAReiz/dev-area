import { comErros, json, lerJson } from '@/server/http';
import { nucleo } from '@/server/nucleo';
import { aparelhoDe } from '../aparelho';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Corpo: PushSubscription.toJSON() ({ endpoint, keys: { p256dh, auth } })
export const POST = comErros(async (req) => {
  const a = aparelhoDe(req);
  if ('erro' in a) return a.erro;
  const { push } = nucleo();
  push.inscrever(a.aparelho, await lerJson(req));
  return json({ ok: true, ...push.estado(a.aparelho) });
});

// Corpo opcional { endpoint }: sem ele, apaga todas as inscrições deste aparelho.
export const DELETE = comErros(async (req) => {
  const a = aparelhoDe(req);
  if ('erro' in a) return a.erro;
  const { push } = nucleo();
  const corpo = await lerJson(req).catch(() => ({}));
  push.desinscrever(a.aparelho, typeof corpo?.endpoint === 'string' ? corpo.endpoint : undefined);
  return json({ ok: true, ...push.estado(a.aparelho) });
});
