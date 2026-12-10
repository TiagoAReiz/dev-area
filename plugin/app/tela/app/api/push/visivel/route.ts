import { comErros, json, lerJson } from '@/server/http';
import { nucleo } from '@/server/nucleo';
import { aparelhoDe } from '../aparelho';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// A tela avisa se está visível neste aparelho; visível, ele não recebe push (já está vendo).
export const POST = comErros(async (req) => {
  const a = aparelhoDe(req);
  if ('erro' in a) return a.erro;
  const { visivel } = await lerJson(req);
  nucleo().push.marcarVisivel(a.aparelho, !!visivel);
  return json({ ok: true });
});
