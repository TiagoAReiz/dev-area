// GET /api/contas: estado das IAs e contas extras (porta do bloco de rotear() do server.mjs).
import { nucleo } from '../../../server/nucleo';
import { json, comErros } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const n = nucleo() as any;
  const extras = n.contas.publico();
  // login de cada conta (o CLI responde rodando com a pasta da conta; nada de ler credenciais)
  await Promise.all(
    Object.entries(extras).flatMap(([ia, lista]) =>
      (lista as any[]).map(async (x) => {
        Object.assign(x, await n.statusLogin(ia, n.contas.ambiente(ia, x.id), n.comando));
      }),
    ),
  );
  const forcar = new URL(req.url).searchParams.has('forcar');
  return json({ contas: await n.estadoContas({ forcar }), extras });
});
