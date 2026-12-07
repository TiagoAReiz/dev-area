import { comErros, json, lerJson, soLocal } from '@/server/http';
import { nucleo } from '@/server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const bloqueio = soLocal(req);
  if (bloqueio) return bloqueio;
  const n = nucleo();
  return json({ rede: n.rede.publico(), escutando: [...n.servidoresRede.keys()], tailscale: await n.estadoTailscale(n.PORTA) });
});

export const POST = comErros(async (req) => {
  const bloqueio = soLocal(req);
  if (bloqueio) return bloqueio;
  const n = nucleo();
  const b = await lerJson(req);
  n.rede.ativar(b.ativo);
  if (n.rede.cfg.ativo) await n.ligarRede(); else n.desligarRede();
  n.emitir(null, { k: 'rede', rede: n.rede.publico() });
  return json({ rede: n.rede.publico(), escutando: [...n.servidoresRede.keys()] });
});
