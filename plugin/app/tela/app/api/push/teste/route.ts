import { comErros, json } from '@/server/http';
import { nucleo } from '@/server/nucleo';
import { aparelhoDe } from '../aparelho';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Manda uma notificação de teste só para este aparelho (mesmo com a tela aberta e as notificações desligadas).
export const POST = comErros(async (req) => {
  const a = aparelhoDe(req);
  if ('erro' in a) return a.erro;
  const enviados = await nucleo().push.notificar(
    { tipo: 'teste', titulo: 'Taylor', corpo: 'Notificações funcionando.', url: '/taylor', tag: 'teste' },
    { teste: true, aparelho: a.aparelho },
  );
  return json({ ok: enviados > 0, enviados });
});
