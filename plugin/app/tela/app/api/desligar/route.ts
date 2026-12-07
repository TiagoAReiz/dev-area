import { comErros, json, soLocal } from '../../../server/http';
import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = comErros(async (req) => {
  const negado = soLocal(req);
  if (negado) return negado;
  const resposta = json({ ok: true });
  // encerra depois de a resposta sair (o núcleo dá 300 ms antes do process.exit)
  setTimeout(() => nucleo().encerrar(), 50);
  return resposta;
});
