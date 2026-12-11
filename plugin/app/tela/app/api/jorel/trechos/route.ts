// GET /api/jorel/trechos: só os trechos de código da sessão do Jorel (para a extensão do VS Code, que não precisa da conversa inteira).
// Atrás do cookie de acesso como o resto da API. Lê o núcleo (globalThis.__devarea); a extração é a mesma da tela (lib/trechos.ts).
import { nucleo } from '../../../../server/nucleo';
import { json, comErros } from '../../../../server/http';
import { trechosDosEventos } from '../../../../lib/trechos';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_TRECHOS = 60;

export const GET = comErros(async () => {
  const n: any = nucleo();
  const j = n.sessoes.jorelAtivo();
  if (!j) return json({ jorel: null, trechos: [] });
  const trechos = trechosDosEventos(j.eventos()).slice(-MAX_TRECHOS);
  return json({ jorel: { id: j.meta.id, pasta: j.meta.pasta, status: j.meta.status, modo: j.meta.jorelModo || 'normal' }, trechos });
});
