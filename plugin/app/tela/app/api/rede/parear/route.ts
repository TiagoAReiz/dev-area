import { comErros, json, lerJson, soLocal } from '@/server/http';
import { nucleo } from '@/server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const POST = comErros(async (req) => {
  const bloqueio = soLocal(req);
  if (bloqueio) return bloqueio;
  const n = nucleo();
  if (!n.rede.cfg.ativo) return json({ erro: 'ligue o acesso pelo celular primeiro' }, 400);
  const b = await lerJson(req);
  let base: string | undefined;
  if (b.tailscale) {
    const ts = await n.estadoTailscale(n.PORTA);
    if (!ts.url) return json({ erro: 'ligue o HTTPS do Tailscale primeiro' }, 400);
    base = ts.url;
  }
  return json(await n.rede.parear(n.PORTA, b.ip, base));
});
