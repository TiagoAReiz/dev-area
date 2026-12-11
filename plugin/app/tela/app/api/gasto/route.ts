import { comErros, json } from '../../../server/http';
import { nucleo } from '../../../server/nucleo';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Painel de gasto: totais e ranking de hoje, gasto das janelas de 5 h e da semana, peso do contexto fixo.
export const GET = comErros(async () => {
  const n = nucleo();
  await n.sessoes.uso({}).catch(() => null); // garante o cache de uso (com o pct real das janelas)
  return json(n.montarGasto());
});
