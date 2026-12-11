// GET /api/auditoria: a trilha de auditoria (plugin/app/auditoria.mjs), mais nova primeiro, com filtros.
// Parâmetros: modo (sozinha | propria | tudo), cats (lista com vírgula), gatilho, resultado, conversa, q, leituras=1,
// desde (ms), antes (cursor "t:id" da página anterior), limite (até 500), baixar=1 (arquivo JSON para guardar).
// Na primeira página (sem "antes") também vem o resumo das últimas 24 h e os nomes de categorias e gatilhos.
import { nucleo } from '../../../server/nucleo';
import { comErros, json } from '../../../server/http';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = comErros(async (req) => {
  const n = nucleo();
  const p = new URL(req.url).searchParams;
  const filtros = {
    modo: p.get('modo') || 'tudo',
    cats: p.get('cats') || '',
    gatilho: p.get('gatilho') || '',
    resultado: p.get('resultado') || '',
    conversa: p.get('conversa') || '',
    q: p.get('q') || '',
    leituras: p.get('leituras') === '1',
    desde: Number(p.get('desde')) || 0,
    antes: p.get('antes') || '',
    limite: Number(p.get('limite')) || 100,
  };
  const pagina = n.auditoria.listar(filtros);
  if (p.get('baixar') === '1') {
    const nome = `trilha-${new Date().toISOString().slice(0, 10)}.json`;
    return new Response(JSON.stringify({ filtros, ...pagina }, null, 2), {
      headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': `attachment; filename="${nome}"`, 'cache-control': 'no-store' },
    });
  }
  if (filtros.antes) return json(pagina);
  return json({ ...pagina, resumo: n.auditoria.resumo({ horas: 24 }), categorias: n.CATEGORIAS_AUDITORIA, gatilhos: n.GATILHOS_AUDITORIA });
});

const naoEncontrada = async () => json({ erro: 'rota não encontrada' }, 404);
export const POST = naoEncontrada;
export const PUT = naoEncontrada;
export const PATCH = naoEncontrada;
export const DELETE = naoEncontrada;
