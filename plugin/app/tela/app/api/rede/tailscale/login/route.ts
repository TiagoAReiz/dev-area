import { json, soLocal } from '@/server/http';
import { nucleo } from '@/server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  const bloqueio = soLocal(req);
  if (bloqueio) return bloqueio;
  try {
    const n = nucleo();
    const { url } = await n.loginTailscale();
    if (url) n.abrirNoNavegador(url);
    return json({ url, tailscale: await n.estadoTailscale(n.PORTA) });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
}
