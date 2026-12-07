import { json, lerJson, soLocal } from '@/server/http';
import { nucleo } from '@/server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: Request): Promise<Response> {
  const bloqueio = soLocal(req);
  if (bloqueio) return bloqueio;
  try {
    const n = nucleo();
    return json({ tailscale: await n.ligarServeTailscale(n.PORTA, (await lerJson(req)).ligar !== false) });
  } catch (e) {
    return json({ erro: e instanceof Error ? e.message : String(e) }, 400);
  }
}
